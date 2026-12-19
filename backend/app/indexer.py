"""QQNT database indexer reusing Tealina28/QQNT_Export (strictly read-only).

Provides a background import job manager with granular stage, progress,
throughput, and diagnostic reporting so the Web UI can present a clear,
responsive import experience.
"""

from __future__ import annotations

import json
import logging
import os
import shutil
import sqlite3
import sys
import threading
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any

from .config import ViewerConfig
from .db import init_index_schema
from .media import MediaResolver

logger = logging.getLogger(__name__)

IMPORT_STAGES = [
    ("validate", "校验数据源"),
    ("connect", "只读连接数据库"),
    ("c2c", "解析私聊消息"),
    ("group", "解析群聊消息"),
    ("dataline", "解析设备同步消息"),
    ("fts", "构建全文检索索引"),
    ("stats", "生成日历与媒体统计"),
    ("finalize", "切换索引库并完成"),
]


@dataclass
class ImportStatus:
    state: str = "idle"  # idle | running | completed | failed | cancelled
    stage: str = "idle"
    stage_label: str = "等待开始"
    stage_index: int = 0
    total_stages: int = len(IMPORT_STAGES)
    progress: float = 0.0  # 0..100 overall
    current: int = 0
    total: int = 0
    speed: float = 0.0  # rows/sec
    message: str = ""
    error: str | None = None
    started_at: float | None = None
    finished_at: float | None = None
    elapsed_sec: float = 0.0
    eta_sec: float | None = None
    stats: dict[str, int] = field(
        default_factory=lambda: {
            "conversations": 0,
            "c2c_messages": 0,
            "group_messages": 0,
            "dataline_messages": 0,
            "total_messages": 0,
            "media_total": 0,
            "media_found": 0,
            "media_missing": 0,
            "parse_errors": 0,
        }
    )
    logs: list[dict[str, str]] = field(default_factory=list)
    stages: list[dict[str, str]] = field(
        default_factory=lambda: [{"key": k, "label": lbl} for k, lbl in IMPORT_STAGES]
    )

    def to_dict(self) -> dict[str, Any]:
        d = asdict(self)
        if self.state == "running" and self.started_at:
            d["elapsed_sec"] = round(time.time() - self.started_at, 1)
        return d


def _add_log(status: ImportStatus, level: str, text: str) -> None:
    ts = datetime.now().strftime("%H:%M:%S")
    status.logs.append({"time": ts, "level": level, "text": text})
    if len(status.logs) > 80:
        status.logs = status.logs[-80:]


def _ensure_upstream_on_path(export_dir: Path) -> None:
    s = str(export_dir)
    if s not in sys.path:
        sys.path.insert(0, s)


def _element_to_dict(el) -> dict[str, Any]:
    """Recursively convert ParsedElement to JSON-serializable dict."""
    t_name = el.type.name.lower()
    raw_content = el.content or {}
    clean: dict[str, Any] = {}
    for k, v in raw_content.items():
        if k in ("quoted_elements", "recalled_elements", "messages"):
            if isinstance(v, list):
                items = []
                for item in v:
                    if hasattr(item, "type") and hasattr(item, "content"):
                        items.append(_element_to_dict(item))
                    elif hasattr(item, "elements") and hasattr(item, "sender_uid"):
                        items.append(
                            {
                                "msg_id": item.msg_id,
                                "sender_uid": item.sender_uid,
                                "sender_num": item.sender_num,
                                "sender_name": item.sender_card or item.sender_nickname or str(item.sender_num or ""),
                                "timestamp": item.timestamp,
                                "elements": [_element_to_dict(sub) for sub in (item.elements or [])],
                            }
                        )
                    else:
                        items.append(str(item))
                clean[k] = items
            else:
                clean[k] = v
        elif isinstance(v, bytes):
            continue
        elif isinstance(v, (str, int, float, bool)) or v is None:
            clean[k] = v
        elif isinstance(v, list):
            clean[k] = [
                _element_to_dict(x) if (hasattr(x, "type") and hasattr(x, "content")) else x
                for x in v
            ]
        elif isinstance(v, dict):
            clean[k] = v
        else:
            clean[k] = str(v)

    return {"type": t_name, "content": clean}


def _classify_message(elements: list[dict[str, Any]]) -> tuple[str, str, str, str]:
    """Return (primary_type, types_mask, search_text, preview_text)."""
    types_set: list[str] = []
    search_parts: list[str] = []
    preview_parts: list[str] = []

    for el in elements:
        t = el["type"]
        c = el["content"]
        if t == "application":
            norm_t = "card"
        elif t == "multi_msg":
            norm_t = "forward"
        elif t in ("market_face", "bubble_face"):
            norm_t = "emoji"
        elif t in ("online_file", "online_folder"):
            norm_t = "file"
        elif t == "red_packet":
            norm_t = "card"
        elif t == "markdown":
            norm_t = "text"
        else:
            norm_t = t

        if norm_t not in types_set:
            types_set.append(norm_t)

        if t == "text":
            txt = (c.get("text") or "").strip()
            if txt:
                search_parts.append(txt)
                preview_parts.append(txt)
        elif t == "image":
            summary = (c.get("text") or "").strip()
            if summary:
                search_parts.append(summary)
                preview_parts.append(summary)
            else:
                preview_parts.append("[图片]")
        elif t == "voice":
            txt = (c.get("text") or "").strip()
            if txt:
                search_parts.append(txt)
                preview_parts.append(f"[语音] {txt}")
            else:
                preview_parts.append("[语音]")
        elif t == "video":
            preview_parts.append("[视频]")
        elif t in ("file", "online_file", "online_folder"):
            fn = (c.get("filename") or c.get("name") or "").strip()
            if fn:
                search_parts.append(fn)
                preview_parts.append(f"[文件] {fn}")
            else:
                preview_parts.append("[文件]")
        elif t in ("emoji", "market_face", "bubble_face"):
            txt = (c.get("text") or "").strip()
            if txt:
                preview_parts.append(txt)
            else:
                preview_parts.append("[表情]")
        elif t == "quote":
            # Keep quoted text out of preview to stay concise
            pass
        elif t == "notice":
            txt = (c.get("text") or "").strip()
            if txt:
                search_parts.append(txt)
                preview_parts.append(txt)
        elif t == "multi_msg":
            title = (c.get("title") or c.get("summary") or "合并转发的聊天记录").strip()
            search_parts.append(title)
            preview_parts.append(f"[聊天记录] {title}")
        elif t in ("application", "red_packet"):
            title = (c.get("title") or c.get("prompt") or c.get("desc") or "").strip()
            if title:
                search_parts.append(title)
                preview_parts.append(f"[卡片] {title}")
            else:
                preview_parts.append("[卡片消息]")
        elif t == "call":
            txt = (c.get("text") or c.get("desc") or "[通话]").strip()
            search_parts.append(txt)
            preview_parts.append(txt)
        elif t == "markdown":
            txt = (c.get("text") or c.get("content") or "").strip()
            if txt:
                search_parts.append(txt)
                preview_parts.append(txt[:80])
        elif t == "location":
            txt = (c.get("name") or c.get("address") or "[位置]").strip()
            search_parts.append(txt)
            preview_parts.append(f"[位置] {txt}")

    # Determine primary type with intuitive precedence
    if not types_set:
        primary = "other"
    elif "forward" in types_set:
        primary = "forward"
    elif "call" in types_set:
        primary = "call"
    elif "notice" in types_set and len(types_set) == 1:
        primary = "notice"
    elif "voice" in types_set:
        primary = "voice"
    elif "video" in types_set:
        primary = "video"
    elif "file" in types_set:
        primary = "file"
    elif "card" in types_set:
        primary = "card"
    elif "image" in types_set and "text" not in types_set:
        primary = "image"
    elif "quote" in types_set:
        primary = "quote"
    elif "image" in types_set:
        primary = "image"
    elif "emoji" in types_set and "text" not in types_set:
        primary = "emoji"
    elif "text" in types_set:
        primary = "text"
    else:
        primary = types_set[0]

    types_mask = "," + ",".join(types_set) + ","
    search_text = " ".join(search_parts)
    preview_text = " ".join(preview_parts).strip()
    if len(preview_text) > 120:
        preview_text = preview_text[:120] + "…"
    return primary, types_mask, search_text, preview_text


def _is_likely_sticker(content: dict[str, Any]) -> bool:
    sub = content.get("sub_type")
    if sub in (1, 2, 7):
        return True
    w = content.get("width") or 0
    h = content.get("height") or 0
    if 0 < w <= 320 and 0 < h <= 320 and (content.get("text") or "").strip():
        return True
    return False


class ImportManager:
    """Thread-safe singleton managing the background indexing job."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._status = ImportStatus()
        self._cancel_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._on_complete_cb = None

    def set_on_complete(self, callback) -> None:
        self._on_complete_cb = callback

    def get_status(self) -> dict[str, Any]:
        with self._lock:
            return self._status.to_dict()

    def is_running(self) -> bool:
        with self._lock:
            return self._status.state == "running"

    def cancel(self) -> bool:
        with self._lock:
            if self._status.state != "running":
                return False
            self._cancel_event.set()
            _add_log(self._status, "warn", "已收到取消请求，正在安全停止…")
            return True

    def start(self, cfg: ViewerConfig) -> bool:
        with self._lock:
            if self._status.state == "running":
                return False
            self._cancel_event.clear()
            self._status = ImportStatus(
                state="running",
                stage="validate",
                stage_label="校验数据源",
                stage_index=1,
                progress=2.0,
                started_at=time.time(),
                message="正在检查数据库与解析组件…",
            )
            _add_log(self._status, "info", "开始导入 QQ 聊天记录（源数据库将以只读模式访问）")
            self._thread = threading.Thread(
                target=self._run_import, args=(cfg,), daemon=True, name="qq-viewer-indexer"
            )
            self._thread.start()
            return True

    def _update(self, **kwargs) -> None:
        with self._lock:
            for k, v in kwargs.items():
                setattr(self._status, k, v)

    def _log(self, level: str, text: str) -> None:
        with self._lock:
            _add_log(self._status, level, text)

    def _check_cancel(self) -> None:
        if self._cancel_event.is_set():
            raise InterruptedError("用户已取消导入")

    def _run_import(self, cfg: ViewerConfig) -> None:
        tmp_db = cfg.resolved_data_dir / "viewer_index.building.db"
        target_db = cfg.index_db_path
        con: sqlite3.Connection | None = None
        t0 = time.monotonic()

        try:
            # 1. Validate
            db_dir = cfg.resolved_db_path
            export_dir = cfg.resolved_qqnt_export_path
            if not db_dir or not (db_dir / "nt_msg.db").is_file():
                raise FileNotFoundError(f"未在目录中找到 nt_msg.db：{db_dir}")
            if not export_dir or not (export_dir / "parser").is_dir():
                raise FileNotFoundError(f"未找到 QQNT_Export 解析库目录：{export_dir or '(未配置)'}")

            self._check_cancel()

            # 2. Connect read-only using QQNT_Export_upstream
            self._update(
                stage="connect",
                stage_label="只读连接数据库",
                stage_index=2,
                progress=6.0,
                message="正在加载 QQNT_Export v3 解析引擎…",
            )
            self._log("info", f"源数据库目录：{db_dir}")
            _ensure_upstream_on_path(export_dir)

            # Force reload-safe import
            from db import DatabaseManager
            from parser import MessageParser
            from parser.dataline import dataline_conversation_name, resolve_dataline_owner_id

            # Reset cached binds inside DatabaseManager so re-importing works cleanly
            DatabaseManager._engines.clear()
            DatabaseManager._binds.clear()
            dbman = DatabaseManager(db_dir)
            parser = MessageParser(dbman)
            resolver = MediaResolver(cfg)
            self_member = parser.get_self_member()
            # Detect true self_uid from nt_msg.db direction column 40013 IN (1, 2)
            # (nt_uid_mapping_table's first row is not always the logged-in account)
            raw_con = sqlite3.connect(f"file:{(db_dir / 'nt_msg.db').as_posix()}?mode=ro", uri=True)
            c2c_est = raw_con.execute("SELECT COUNT(*) FROM c2c_msg_table").fetchone()[0]
            group_est = raw_con.execute("SELECT COUNT(*) FROM group_msg_table").fetchone()[0]
            try:
                dataline_est = raw_con.execute("SELECT COUNT(*) FROM dataline_msg_table").fetchone()[0]
            except sqlite3.OperationalError:
                dataline_est = 0
            detected_self = raw_con.execute(
                'SELECT "40020", "40033", COUNT(*) AS cnt FROM c2c_msg_table '
                'WHERE "40013" IN (1, 2) AND "40020" IS NOT NULL AND "40020" != "" '
                'GROUP BY "40020" ORDER BY cnt DESC LIMIT 1'
            ).fetchone()
            raw_con.close()

            if detected_self and detected_self[0]:
                self_uid = str(detected_self[0])
                self._log("info", f"已识别本人账号：{detected_self[1] or self_uid}")
            else:
                self_uid = self_member.platform_id if self_member else ""

            if tmp_db.exists():
                tmp_db.unlink()
            for suf in ("-wal", "-shm"):
                p = Path(f"{tmp_db}{suf}")
                if p.exists():
                    p.unlink()

            con = sqlite3.connect(str(tmp_db), isolation_level=None)
            con.execute("PRAGMA journal_mode=WAL")
            con.execute("PRAGMA synchronous=OFF")
            con.execute("PRAGMA cache_size=-65536")
            init_index_schema(con)

            total_est = max(1, c2c_est + group_est + dataline_est)
            self._log(
                "info",
                f"预计待解析消息：私聊 {c2c_est:,} / 群聊 {group_est:,} / 设备同步 {dataline_est:,}",
            )

            stats = {
                "conversations": 0,
                "c2c_messages": 0,
                "group_messages": 0,
                "dataline_messages": 0,
                "total_messages": 0,
                "media_total": 0,
                "media_found": 0,
                "media_missing": 0,
                "parse_errors": 0,
            }

            processed_global = 0
            parse_t0 = time.monotonic()
            msg_batch: list[tuple] = []
            media_batch: list[tuple] = []

            def flush_batches() -> None:
                if msg_batch:
                    con.executemany(
                        """
                        INSERT INTO messages (
                            conv_id, msg_id, msg_seq, timestamp, date_str,
                            sender_id, sender_qq, sender_name, is_self,
                            primary_type, types_mask, search_text, preview_text,
                            elements_json, reactions_json, quoted_msg_id, quoted_msg_seq
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                        """,
                        msg_batch,
                    )
                    msg_batch.clear()
                if media_batch:
                    con.executemany(
                        """
                        INSERT INTO media_index (
                            conv_id, msg_seq_idx, timestamp, date_str, month_str,
                            media_type, md5, filename, width, height, size_bytes,
                            duration, is_sticker, is_flash, available, tier
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                        """,
                        media_batch,
                    )
                    media_batch.clear()

            def emit_progress(stage: str, stage_label: str, stage_index: int, msg: str) -> None:
                elapsed = max(0.01, time.monotonic() - parse_t0)
                speed = processed_global / elapsed
                frac = min(1.0, processed_global / total_est)
                # Parsing occupies 10% -> 82% of overall progress bar
                pct = 10.0 + frac * 72.0
                rem = max(0, total_est - processed_global)
                eta = round(rem / speed, 1) if speed > 1 else None
                self._update(
                    stage=stage,
                    stage_label=stage_label,
                    stage_index=stage_index,
                    progress=round(pct, 1),
                    current=processed_global,
                    total=total_est,
                    speed=round(speed, 0),
                    eta_sec=eta,
                    message=msg,
                    stats=dict(stats),
                )

            def process_one_message(conv_id: str, parsed, sender_map: dict[str, str], conv_agg: dict) -> None:
                nonlocal processed_global
                elements = [_element_to_dict(el) for el in (parsed.elements or [])]
                primary_type, types_mask, search_text, preview_text = _classify_message(elements)
                ts = int(parsed.timestamp or 0)
                dt = datetime.fromtimestamp(ts) if ts > 0 else datetime(1970, 1, 1)
                date_str = dt.strftime("%Y-%m-%d")
                month_str = dt.strftime("%Y-%m")
                is_self = 1 if (self_uid and parsed.sender_uid == self_uid) else 0
                sender_name = (
                    parsed.sender_card
                    or parsed.sender_nickname
                    or sender_map.get(parsed.sender_uid)
                    or str(parsed.sender_num or parsed.sender_uid)
                )
                reactions = [
                    {
                        "emoji_id": r.emoji_id,
                        "count": r.count,
                        "is_self": r.is_self,
                    }
                    for r in (parsed.reactions or [])
                    if r.count and r.count > 0 and r.emoji_id
                ]

                cur = con.execute(
                    """
                    INSERT INTO messages (
                        conv_id, msg_id, msg_seq, timestamp, date_str,
                        sender_id, sender_qq, sender_name, is_self,
                        primary_type, types_mask, search_text, preview_text,
                        elements_json, reactions_json, quoted_msg_id, quoted_msg_seq
                    ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
                    """,
                    (
                        conv_id,
                        str(parsed.msg_id) if parsed.msg_id else None,
                        int(parsed.seq) if parsed.seq is not None else None,
                        ts,
                        date_str,
                        parsed.sender_uid or "",
                        str(parsed.sender_num) if parsed.sender_num else None,
                        sender_name,
                        is_self,
                        primary_type,
                        types_mask,
                        search_text,
                        preview_text,
                        json.dumps(elements, ensure_ascii=False),
                        json.dumps(reactions, ensure_ascii=False),
                        str(parsed.quoted_msg_id) if parsed.quoted_msg_id else None,
                        int(parsed.quoted_msg_seq) if parsed.quoted_msg_seq else None,
                    ),
                )
                seq_idx = cur.lastrowid

                # Collect media_index entries for gallery & missing-media statistics
                for el in elements:
                    et = el["type"]
                    ec = el["content"]
                    if et == "image":
                        md5 = (ec.get("md5") or "").strip().upper()
                        path, tier = resolver.resolve_image(md5) if md5 else (None, None)
                        avail = 1 if path else 0
                        stats["media_total"] += 1
                        if avail:
                            stats["media_found"] += 1
                        else:
                            stats["media_missing"] += 1
                        conv_agg["image_count"] += 1
                        media_batch.append(
                            (
                                conv_id, seq_idx, ts, date_str, month_str,
                                "image", md5 or None, ec.get("filename"),
                                ec.get("width") or 0, ec.get("height") or 0,
                                ec.get("size") or 0, 0,
                                1 if _is_likely_sticker(ec) else 0,
                                1 if ec.get("is_flash") else 0,
                                avail, tier,
                            )
                        )
                    elif et == "voice":
                        vp = resolver.resolve_voice(
                            md5=ec.get("md5"),
                            filename=ec.get("filename"),
                            content_hash=ec.get("content_hash"),
                        )
                        avail = 1 if vp else 0
                        stats["media_total"] += 1
                        if avail:
                            stats["media_found"] += 1
                        else:
                            stats["media_missing"] += 1
                        conv_agg["voice_count"] += 1
                        media_batch.append(
                            (
                                conv_id, seq_idx, ts, date_str, month_str,
                                "voice", ec.get("md5"), ec.get("filename"),
                                0, 0, ec.get("size") or 0, ec.get("duration") or 0,
                                0, 0, avail, "ptt" if avail else None,
                            )
                        )
                    elif et == "video":
                        vp = resolver.resolve_video(
                            filename=ec.get("filename"),
                            cover_filename=ec.get("cover_filename"),
                            want_cover=False,
                        )
                        avail = 1 if vp else 0
                        stats["media_total"] += 1
                        if avail:
                            stats["media_found"] += 1
                        else:
                            stats["media_missing"] += 1
                        conv_agg["video_count"] += 1
                        media_batch.append(
                            (
                                conv_id, seq_idx, ts, date_str, month_str,
                                "video", None, ec.get("filename"),
                                ec.get("width") or 0, ec.get("height") or 0,
                                ec.get("size") or 0, ec.get("duration") or 0,
                                0, 0, avail, "shortvideo" if avail else None,
                            )
                        )
                    elif et in ("file", "online_file"):
                        fp = resolver.resolve_file(ec.get("filename"))
                        avail = 1 if fp else 0
                        stats["media_total"] += 1
                        if avail:
                            stats["media_found"] += 1
                        else:
                            stats["media_missing"] += 1
                        conv_agg["file_count"] += 1
                        media_batch.append(
                            (
                                conv_id, seq_idx, ts, date_str, month_str,
                                "file", ec.get("md5"), ec.get("filename"),
                                0, 0, ec.get("size") or 0, 0,
                                0, 0, avail, "qqfile" if avail else None,
                            )
                        )

                conv_agg["count"] += 1
                if conv_agg["first_ts"] is None or ts < conv_agg["first_ts"]:
                    conv_agg["first_ts"] = ts
                if conv_agg["last_ts"] is None or ts >= conv_agg["last_ts"]:
                    conv_agg["last_ts"] = ts
                    conv_agg["last_preview"] = preview_text or f"[{primary_type}]"
                    conv_agg["last_sender"] = sender_name

                processed_global += 1

            # 3. C2C conversations
            self._update(
                stage="c2c",
                stage_label="解析私聊消息",
                stage_index=3,
                progress=10.0,
                message="正在扫描私聊会话…",
            )
            c2c_map = dbman.c2c_messages([])
            self._log("info", f"发现 {len(c2c_map)} 个私聊会话")
            for uid, query in c2c_map.items():
                self._check_cancel()
                conv_id = f"c2c:{uid}"
                profile = dbman.profile_info(uid)
                other_member = parser.get_c2c_member(uid)
                peer_qq = str(other_member.qq_num) if (other_member and other_member.qq_num) else None
                title = (
                    (profile.remark or profile.nickname) if profile else None
                ) or peer_qq or uid

                sender_map: dict[str, str] = {}
                if other_member:
                    name = other_member.get_display_name()
                    sender_map[other_member.platform_id] = name
                    con.execute(
                        "INSERT OR REPLACE INTO members VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            conv_id, other_member.platform_id, peer_qq, name,
                            other_member.nickname, other_member.remark, None,
                            other_member.avatar, 0, 0, 0,
                        ),
                    )
                if self_member:
                    s_name = self_member.get_display_name()
                    sender_map[self_member.platform_id] = s_name
                    con.execute(
                        "INSERT OR REPLACE INTO members VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            conv_id, self_member.platform_id, str(self_member.qq_num), s_name,
                            self_member.nickname, self_member.remark, None,
                            self_member.avatar, 1, 0, 0,
                        ),
                    )

                agg = {
                    "count": 0, "first_ts": None, "last_ts": None,
                    "last_preview": "", "last_sender": "",
                    "image_count": 0, "voice_count": 0, "video_count": 0, "file_count": 0,
                }
                con.execute("BEGIN")
                for i, row in enumerate(query.yield_per(1000)):
                    self._check_cancel()
                    try:
                        parsed = parser.parse_c2c_message(row)
                        process_one_message(conv_id, parsed, sender_map, agg)
                        stats["c2c_messages"] += 1
                    except Exception:
                        stats["parse_errors"] += 1
                    if (i + 1) % 500 == 0:
                        if media_batch:
                            con.executemany(
                                """INSERT INTO media_index (
                                    conv_id, msg_seq_idx, timestamp, date_str, month_str,
                                    media_type, md5, filename, width, height, size_bytes,
                                    duration, is_sticker, is_flash, available, tier
                                ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                                media_batch,
                            )
                            media_batch.clear()
                        con.commit()
                        con.execute("BEGIN")
                        emit_progress("c2c", "解析私聊消息", 3, f"正在解析私聊：{title}（{agg['count']:,} 条）")
                if media_batch:
                    con.executemany(
                        """INSERT INTO media_index (
                            conv_id, msg_seq_idx, timestamp, date_str, month_str,
                            media_type, md5, filename, width, height, size_bytes,
                            duration, is_sticker, is_flash, available, tier
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                        media_batch,
                    )
                    media_batch.clear()
                con.commit()

                if agg["count"] > 0:
                    con.execute(
                        "INSERT OR REPLACE INTO conversations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            conv_id, "c2c", peer_qq, uid, title,
                            profile.nickname if profile else None,
                            profile.remark if profile else None,
                            other_member.avatar if other_member else None,
                            agg["count"], agg["first_ts"], agg["last_ts"],
                            agg["last_preview"], agg["last_sender"],
                            agg["image_count"], agg["voice_count"], agg["video_count"], agg["file_count"],
                        ),
                    )
                    con.commit()
                    stats["conversations"] += 1
                    self._log("info", f"私聊「{title}」完成：{agg['count']:,} 条消息")

            # 4. Group conversations
            self._update(
                stage="group",
                stage_label="解析群聊消息",
                stage_index=4,
                message="正在扫描群聊会话…",
            )
            group_map = dbman.group_messages([])
            self._log("info", f"发现 {len(group_map)} 个群聊会话")
            for group_num, query in group_map.items():
                self._check_cancel()
                conv_id = f"group:{group_num}"
                g_info = dbman.group_info(group_num)
                title = g_info.display_name
                members = parser.get_group_conversation_members(group_num, query, g_info.owner_uid)
                sender_map = {}
                for m in members:
                    dn = m.get_display_name()
                    sender_map[m.platform_id] = dn
                    con.execute(
                        "INSERT OR REPLACE INTO members VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            conv_id, m.platform_id, str(m.qq_num) if m.qq_num else None, dn,
                            m.nickname, m.remark, m.group_nickname, m.avatar,
                            1 if (self_uid and m.platform_id == self_uid) else 0,
                            1 if m.is_owner else 0, 1 if m.is_admin else 0,
                        ),
                    )

                agg = {
                    "count": 0, "first_ts": None, "last_ts": None,
                    "last_preview": "", "last_sender": "",
                    "image_count": 0, "voice_count": 0, "video_count": 0, "file_count": 0,
                }
                con.execute("BEGIN")
                for row in query.yield_per(1000):
                    self._check_cancel()
                    try:
                        parsed = parser.parse_group_message(row)
                        process_one_message(conv_id, parsed, sender_map, agg)
                        stats["group_messages"] += 1
                    except Exception:
                        stats["parse_errors"] += 1
                if media_batch:
                    con.executemany(
                        """INSERT INTO media_index (
                            conv_id, msg_seq_idx, timestamp, date_str, month_str,
                            media_type, md5, filename, width, height, size_bytes,
                            duration, is_sticker, is_flash, available, tier
                        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                        media_batch,
                    )
                    media_batch.clear()
                con.commit()

                if agg["count"] > 0:
                    con.execute(
                        "INSERT OR REPLACE INTO conversations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            conv_id, "group", str(group_num), None, title,
                            g_info.name, g_info.remark, None,
                            agg["count"], agg["first_ts"], agg["last_ts"],
                            agg["last_preview"], agg["last_sender"],
                            agg["image_count"], agg["voice_count"], agg["video_count"], agg["file_count"],
                        ),
                    )
                    con.commit()
                    stats["conversations"] += 1
                    self._log("info", f"群聊「{title}」完成：{agg['count']:,} 条消息")
                emit_progress("group", "解析群聊消息", 4, f"正在解析群聊：{title}")

            # 5. Dataline conversations
            self._update(
                stage="dataline",
                stage_label="解析设备同步消息",
                stage_index=5,
                message="正在扫描跨设备同步消息…",
            )
            try:
                dl_map = dbman.dataline_messages()
                owner_id = resolve_dataline_owner_id(cfg.dataline_owner)
                for part_uid, query in dl_map.items():
                    self._check_cancel()
                    conv_id = f"dataline:{part_uid}"
                    model = query.column_descriptions[0]["entity"]
                    sender_rows = list(query.with_entities(model.sender_uid, model.sender_num).distinct())
                    title = dataline_conversation_name(
                        (r.sender_uid for r in sender_rows), owner_id, part_uid
                    )
                    members = parser.get_dataline_members(sender_rows, owner_id)
                    sender_map = {m.platform_id: m.get_display_name() for m in members}
                    agg = {
                        "count": 0, "first_ts": None, "last_ts": None,
                        "last_preview": "", "last_sender": "",
                        "image_count": 0, "voice_count": 0, "video_count": 0, "file_count": 0,
                    }
                    con.execute("BEGIN")
                    for row in query.yield_per(500):
                        try:
                            parsed = parser.parse_dataline_message(row)
                            process_one_message(conv_id, parsed, sender_map, agg)
                            stats["dataline_messages"] += 1
                        except Exception:
                            stats["parse_errors"] += 1
                    if media_batch:
                        con.executemany(
                            """INSERT INTO media_index (
                                conv_id, msg_seq_idx, timestamp, date_str, month_str,
                                media_type, md5, filename, width, height, size_bytes,
                                duration, is_sticker, is_flash, available, tier
                            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                            media_batch,
                        )
                        media_batch.clear()
                    con.commit()
                    if agg["count"] > 0:
                        con.execute(
                            "INSERT OR REPLACE INTO conversations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                            (
                                conv_id, "dataline", None, part_uid, title,
                                None, None, None,
                                agg["count"], agg["first_ts"], agg["last_ts"],
                                agg["last_preview"], agg["last_sender"],
                                agg["image_count"], agg["voice_count"], agg["video_count"], agg["file_count"],
                            ),
                        )
                        con.commit()
                        stats["conversations"] += 1
            except Exception as exc:
                self._log("warn", f"跳过设备同步消息：{exc}")

            stats["total_messages"] = (
                stats["c2c_messages"] + stats["group_messages"] + stats["dataline_messages"]
            )
            self._check_cancel()

            # 6. Build FTS5 index
            self._update(
                stage="fts",
                stage_label="构建全文检索索引",
                stage_index=6,
                progress=85.0,
                message="正在构建中文全文搜索索引（FTS5 Trigram）…",
                stats=dict(stats),
            )
            self._log("info", "正在构建 FTS5 全文搜索索引…")
            con.execute(
                """
                INSERT INTO messages_fts(rowid, search_text, conv_id)
                SELECT seq_idx, search_text, conv_id
                FROM messages
                WHERE search_text != ''
                """
            )
            con.commit()
            self._check_cancel()

            # 7. Daily stats
            self._update(
                stage="stats",
                stage_label="生成日历与媒体统计",
                stage_index=7,
                progress=93.0,
                message="正在汇总每日消息热度与日历跳转索引…",
            )
            con.execute(
                """
                INSERT INTO daily_stats(conv_id, date_str, msg_count, first_seq_idx)
                SELECT conv_id, date_str, COUNT(*), MIN(seq_idx)
                FROM messages
                GROUP BY conv_id, date_str
                """
            )
            con.execute(
                "INSERT OR REPLACE INTO meta VALUES (?, ?)",
                ("imported_at", datetime.now().isoformat(timespec="seconds")),
            )
            con.execute(
                "INSERT OR REPLACE INTO meta VALUES (?, ?)",
                ("stats_json", json.dumps(stats, ensure_ascii=False)),
            )
            con.commit()

            # 8. Finalize atomic swap
            self._update(
                stage="finalize",
                stage_label="切换索引库并完成",
                stage_index=8,
                progress=98.0,
                message="正在原子切换索引数据库…",
            )
            con.close()
            con = None

            # Notify caller to close any read handles before replacing on Windows
            if self._on_complete_cb:
                self._on_complete_cb(pre_swap=True)

            if target_db.exists():
                backup = target_db.with_suffix(".db.bak")
                if backup.exists():
                    backup.unlink()
                shutil.move(str(target_db), str(backup))
                shutil.move(str(tmp_db), str(target_db))
                backup.unlink(missing_ok=True)
            else:
                shutil.move(str(tmp_db), str(target_db))

            # Clean stale wal/shm next to target
            for suf in ("-wal", "-shm"):
                Path(f"{target_db}{suf}").unlink(missing_ok=True)

            if self._on_complete_cb:
                self._on_complete_cb(pre_swap=False)

            elapsed = round(time.monotonic() - t0, 1)
            hit_rate = (
                round(stats["media_found"] * 100 / stats["media_total"], 1)
                if stats["media_total"] > 0
                else 0.0
            )
            self._log(
                "info",
                f"导入完成！共 {stats['conversations']} 个会话、{stats['total_messages']:,} 条消息，"
                f"媒体命中 {stats['media_found']:,}/{stats['media_total']:,} ({hit_rate}%)，耗时 {elapsed}s",
            )
            self._update(
                state="completed",
                stage="done",
                stage_label="导入完成",
                stage_index=len(IMPORT_STAGES),
                progress=100.0,
                elapsed_sec=elapsed,
                eta_sec=0,
                finished_at=time.time(),
                message=f"已完成导入：{stats['total_messages']:,} 条消息，媒体命中率 {hit_rate}%",
                stats=dict(stats),
            )
        except InterruptedError as exc:
            if con:
                con.close()
            tmp_db.unlink(missing_ok=True)
            self._log("warn", str(exc))
            self._update(
                state="cancelled",
                stage="cancelled",
                stage_label="已取消",
                message=str(exc),
                finished_at=time.time(),
                elapsed_sec=round(time.monotonic() - t0, 1),
            )
        except Exception as exc:
            logger.exception("Import failed")
            if con:
                con.close()
            tmp_db.unlink(missing_ok=True)
            self._log("error", f"导入失败：{exc}")
            self._update(
                state="failed",
                stage="failed",
                stage_label="导入失败",
                error=str(exc),
                message=f"导入失败：{exc}",
                finished_at=time.time(),
                elapsed_sec=round(time.monotonic() - t0, 1),
            )


import_manager = ImportManager()
