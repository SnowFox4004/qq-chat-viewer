"""Configuration management and local data-source inspection."""

from __future__ import annotations

import os
import tomllib
from pathlib import Path
from typing import Any

from pydantic import BaseModel, Field

PROJECT_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_CONFIG_PATH = Path(os.environ.get("QQ_VIEWER_CONFIG") or (PROJECT_ROOT / "config.local.toml"))
EXAMPLE_CONFIG_PATH = PROJECT_ROOT / "config.example.toml"

QQNT_EXPORT_AUTO_CANDIDATES = (
    "./vendor/QQNT_Export",
    "./QQNT_Export",
    "../QQNT_Export",
    "../QQNT_Export_upstream",
)


class ViewerConfig(BaseModel):
    db_path: str = ""
    pic_path: str = ""
    fallback_pic_path: str = ""
    ptt_path: str = ""
    video_path: str = ""
    file_path: str = ""
    avatar_path: str = ""
    qqnt_export_path: str = ""
    data_dir: str = "./data"
    dataline_owner: str = "pc"

    def resolve(self, raw_path: str) -> Path | None:
        raw = (raw_path or "").strip()
        if not raw:
            return None
        p = Path(raw)
        if not p.is_absolute():
            p = (PROJECT_ROOT / p).resolve()
        return p

    @property
    def resolved_db_path(self) -> Path | None:
        return self.resolve(self.db_path)

    @property
    def resolved_pic_path(self) -> Path | None:
        return self.resolve(self.pic_path)

    @property
    def resolved_fallback_pic_path(self) -> Path | None:
        return self.resolve(self.fallback_pic_path)

    @property
    def resolved_ptt_path(self) -> Path | None:
        return self.resolve(self.ptt_path)

    @property
    def resolved_video_path(self) -> Path | None:
        return self.resolve(self.video_path)

    @property
    def resolved_file_path(self) -> Path | None:
        return self.resolve(self.file_path)

    @property
    def resolved_avatar_path(self) -> Path | None:
        return self.resolve(self.avatar_path)

    @property
    def resolved_qqnt_export_path(self) -> Path | None:
        explicit = self.resolve(self.qqnt_export_path)
        if explicit is not None:
            return explicit
        for rel in QQNT_EXPORT_AUTO_CANDIDATES:
            cand = self.resolve(rel)
            if cand and (cand / "parser").is_dir():
                return cand
        return None

    @property
    def resolved_data_dir(self) -> Path:
        env_dir = os.environ.get("QQ_VIEWER_DATA_DIR", "").strip()
        p = self.resolve(env_dir or self.data_dir) or (PROJECT_ROOT / "data")
        p.mkdir(parents=True, exist_ok=True)
        return p

    @property
    def index_db_path(self) -> Path:
        return self.resolved_data_dir / "viewer_index.db"

    @property
    def voice_cache_dir(self) -> Path:
        d = self.resolved_data_dir / "voice_cache"
        d.mkdir(parents=True, exist_ok=True)
        return d


def _escape_toml_str(value: str) -> str:
    return value.replace("\\", "\\\\").replace('"', '\\"')


def load_config() -> ViewerConfig:
    target = DEFAULT_CONFIG_PATH if DEFAULT_CONFIG_PATH.is_file() else EXAMPLE_CONFIG_PATH
    if target.is_file():
        with target.open("rb") as f:
            data = tomllib.load(f)
        return ViewerConfig(**{k: v for k, v in data.items() if isinstance(v, str)})
    return ViewerConfig()


def save_config(cfg: ViewerConfig) -> ViewerConfig:
    lines = [
        "# Auto-saved by QQ Chat History Viewer (local only, gitignored)",
        f'db_path = "{_escape_toml_str(cfg.db_path)}"',
        f'pic_path = "{_escape_toml_str(cfg.pic_path)}"',
        f'fallback_pic_path = "{_escape_toml_str(cfg.fallback_pic_path)}"',
        f'ptt_path = "{_escape_toml_str(cfg.ptt_path)}"',
        f'video_path = "{_escape_toml_str(cfg.video_path)}"',
        f'file_path = "{_escape_toml_str(cfg.file_path)}"',
        f'avatar_path = "{_escape_toml_str(cfg.avatar_path)}"',
        f'qqnt_export_path = "{_escape_toml_str(cfg.qqnt_export_path)}"',
        f'data_dir = "{_escape_toml_str(cfg.data_dir)}"',
        f'dataline_owner = "{_escape_toml_str(cfg.dataline_owner)}"',
        "",
    ]
    DEFAULT_CONFIG_PATH.write_text("\n".join(lines), encoding="utf-8")
    return cfg


def _count_files(path: Path | None, max_scan: int = 50000) -> int:
    if not path or not path.is_dir():
        return 0
    count = 0
    for _, _, files in os.walk(path):
        count += len(files)
        if count >= max_scan:
            break
    return count


def inspect_sources(cfg: ViewerConfig) -> dict[str, Any]:
    """Inspect configured directories so the UI can give clear, friendly diagnostics."""
    db_dir = cfg.resolved_db_path
    db_files = {}
    if db_dir and db_dir.is_dir():
        for name in ("nt_msg.db", "profile_info.db", "group_info.db", "emoji.db"):
            f = db_dir / name
            db_files[name] = {
                "exists": f.is_file(),
                "size_bytes": f.stat().st_size if f.is_file() else 0,
            }
    else:
        for name in ("nt_msg.db", "profile_info.db", "group_info.db", "emoji.db"):
            db_files[name] = {"exists": False, "size_bytes": 0}

    pic_dir = cfg.resolved_pic_path
    pic_sub = {}
    if pic_dir and pic_dir.is_dir():
        for sub in ("chatraw", "chatimg", "chatthumb"):
            sub_p = pic_dir / sub
            pic_sub[sub] = _count_files(sub_p) if sub_p.is_dir() else 0
    else:
        pic_sub = {"chatraw": 0, "chatimg": 0, "chatthumb": 0}

    ptt_dir = cfg.resolved_ptt_path
    video_dir = cfg.resolved_video_path
    file_dir = cfg.resolved_file_path
    avatar_dir = cfg.resolved_avatar_path
    export_dir = cfg.resolved_qqnt_export_path

    return {
        "ready_to_import": bool(
            db_files["nt_msg.db"]["exists"]
            and export_dir
            and (export_dir / "parser").is_dir()
        ),
        "db_dir": {
            "raw": cfg.db_path,
            "resolved": str(db_dir) if db_dir else "",
            "exists": bool(db_dir and db_dir.is_dir()),
            "files": db_files,
        },
        "pic_dir": {
            "raw": cfg.pic_path,
            "resolved": str(pic_dir) if pic_dir else "",
            "exists": bool(pic_dir and pic_dir.is_dir()),
            "counts": pic_sub,
            "total_files": sum(pic_sub.values()),
        },
        "ptt_dir": {
            "raw": cfg.ptt_path,
            "resolved": str(ptt_dir) if ptt_dir else "",
            "exists": bool(ptt_dir and ptt_dir.is_dir()),
            "total_files": _count_files(ptt_dir),
        },
        "video_dir": {
            "raw": cfg.video_path,
            "resolved": str(video_dir) if video_dir else "",
            "exists": bool(video_dir and video_dir.is_dir()),
            "total_files": _count_files(video_dir),
        },
        "file_dir": {
            "raw": cfg.file_path,
            "resolved": str(file_dir) if file_dir else "",
            "exists": bool(file_dir and file_dir.is_dir()),
            "total_files": _count_files(file_dir),
        },
        "avatar_dir": {
            "raw": cfg.avatar_path,
            "resolved": str(avatar_dir) if avatar_dir else "",
            "exists": bool(avatar_dir and avatar_dir.is_dir()),
            "total_files": _count_files(avatar_dir),
        },
        "qqnt_export_dir": {
            "raw": cfg.qqnt_export_path,
            "resolved": str(export_dir) if export_dir else "",
            "exists": bool(export_dir and (export_dir / "parser").is_dir()),
        },
    }


def validate_config_fields(cfg: ViewerConfig) -> dict[str, Any]:
    """Fast per-field path validation before allowing the user to save config."""
    sources = inspect_sources(cfg)
    fields: dict[str, dict[str, Any]] = {}

    # 1. db_path (required)
    db_info = sources["db_dir"]
    if not (cfg.db_path or "").strip():
        fields["db_path"] = {"status": "error", "message": "数据库目录不能为空", "resolved": ""}
    elif not db_info["exists"]:
        fields["db_path"] = {"status": "error", "message": "目录不存在，请检查路径", "resolved": db_info["resolved"]}
    elif not db_info["files"]["nt_msg.db"]["exists"]:
        fields["db_path"] = {"status": "error", "message": "目录存在，但未找到 nt_msg.db", "resolved": db_info["resolved"]}
    else:
        found_extras = [n for n in ("profile_info.db", "group_info.db", "emoji.db") if db_info["files"][n]["exists"]]
        extra_str = f"，另含 {', '.join(found_extras)}" if found_extras else ""
        fields["db_path"] = {
            "status": "ok",
            "message": f"已检测到 nt_msg.db{extra_str}",
            "resolved": db_info["resolved"],
        }

    # 2. pic_path (optional)
    pic_info = sources["pic_dir"]
    if not (cfg.pic_path or "").strip():
        fields["pic_path"] = {"status": "warn", "message": "留空将跳过图片与表情包缓存", "resolved": ""}
    elif not pic_info["exists"]:
        fields["pic_path"] = {"status": "error", "message": "目录不存在", "resolved": pic_info["resolved"]}
    elif pic_info["total_files"] == 0:
        fields["pic_path"] = {"status": "warn", "message": "目录存在，但未找到 chatraw/chatimg/chatthumb 文件", "resolved": pic_info["resolved"]}
    else:
        c = pic_info["counts"]
        fields["pic_path"] = {
            "status": "ok",
            "message": f"共 {pic_info['total_files']:,} 个缓存（原图 {c['chatraw']} / 清晰 {c['chatimg']} / 缩略 {c['chatthumb']}）",
            "resolved": pic_info["resolved"],
        }

    # 3. Other optional media directories
    optional_specs = [
        ("ptt_path", "ptt_dir", "语音缓存"),
        ("video_path", "video_dir", "短视频缓存"),
        ("file_path", "file_dir", "接收文件"),
        ("avatar_path", "avatar_dir", "本地头像"),
    ]
    for key, src_key, label in optional_specs:
        info = sources[src_key]
        raw_val = (getattr(cfg, key, "") or "").strip()
        if not raw_val:
            fields[key] = {"status": "warn", "message": f"留空将跳过{label}", "resolved": ""}
        elif not info["exists"]:
            fields[key] = {"status": "error", "message": "目录不存在", "resolved": info["resolved"]}
        elif info["total_files"] == 0:
            fields[key] = {"status": "warn", "message": f"目录存在，但暂未发现{label}文件", "resolved": info["resolved"]}
        else:
            fields[key] = {
                "status": "ok",
                "message": f"目录有效，共 {info['total_files']:,} 个文件",
                "resolved": info["resolved"],
            }

    # 4. QQNT_Export parser directory (required; supports auto-discovery when blank)
    exp_info = sources["qqnt_export_dir"]
    raw_exp = (cfg.qqnt_export_path or "").strip()
    if exp_info["exists"]:
        msg = (
            f"已自动探测到解析库：{exp_info['resolved']}"
            if not raw_exp
            else "已检测到 QQNT_Export 解析引擎 (parser/)"
        )
        fields["qqnt_export_path"] = {"status": "ok", "message": msg, "resolved": exp_info["resolved"]}
    elif not raw_exp:
        fields["qqnt_export_path"] = {
            "status": "error",
            "message": "未自动找到 QQNT_Export，请克隆至 ./vendor/QQNT_Export 或手动指定路径",
            "resolved": "",
        }
    else:
        fields["qqnt_export_path"] = {
            "status": "error",
            "message": "目录无效或缺少 parser/ 子目录，请指向 Tealina28/QQNT_Export 仓库根目录",
            "resolved": exp_info["resolved"],
        }

    can_save = all(f["status"] != "error" for f in fields.values())
    return {
        "can_save": can_save,
        "fields": fields,
        "sources": sources,
    }
