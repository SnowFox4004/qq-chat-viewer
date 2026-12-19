"""Paginated, anchor-based, and filtered message query endpoints."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, HTTPException, Query

from ..state import state

router = APIRouter(prefix="/api/messages", tags=["messages"])


def _require_db():
    con = state.get_db()
    if con is None:
        raise HTTPException(status_code=503, detail="尚未建立聊天记录索引，请先导入数据")
    return con


def _row_to_msg(row) -> dict[str, Any]:
    return {
        "seq_idx": row["seq_idx"],
        "conv_id": row["conv_id"],
        "msg_id": row["msg_id"],
        "msg_seq": row["msg_seq"],
        "timestamp": row["timestamp"],
        "date_str": row["date_str"],
        "sender_id": row["sender_id"],
        "sender_qq": row["sender_qq"],
        "sender_name": row["sender_name"],
        "is_self": bool(row["is_self"]),
        "primary_type": row["primary_type"],
        "preview_text": row["preview_text"],
        "elements": json.loads(row["elements_json"]),
        "reactions": json.loads(row["reactions_json"] or "[]"),
        "quoted_msg_id": row["quoted_msg_id"],
        "quoted_msg_seq": row["quoted_msg_seq"],
    }


def _build_filter_clauses(
    conv_id: str,
    msg_type: str | None,
    sender_id: str | None,
    date_from: str | None,
    date_to: str | None,
) -> tuple[list[str], list[Any]]:
    clauses = ["conv_id = ?"]
    params: list[Any] = [conv_id]
    if msg_type and msg_type != "all":
        clauses.append("types_mask LIKE ?")
        params.append(f"%,{msg_type},%")
    if sender_id:
        clauses.append("sender_id = ?")
        params.append(sender_id)
    if date_from:
        clauses.append("date_str >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("date_str <= ?")
        params.append(date_to)
    return clauses, params


@router.get("")
def get_messages(
    conv_id: str = Query(...),
    before: int | None = Query(None, description="Load messages with seq_idx < before"),
    after: int | None = Query(None, description="Load messages with seq_idx > after"),
    around: int | None = Query(None, description="Load messages centered around seq_idx"),
    msg_type: str | None = Query(None),
    sender_id: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    limit: int = Query(60, ge=1, le=200),
):
    con = _require_db()
    clauses, params = _build_filter_clauses(conv_id, msg_type, sender_id, date_from, date_to)

    if around is not None:
        half = max(10, limit // 2)
        base_where = " AND ".join(clauses)
        before_rows = con.execute(
            f"SELECT * FROM messages WHERE {base_where} AND seq_idx <= ? ORDER BY timestamp DESC, seq_idx DESC LIMIT ?",
            [*params, around, half],
        ).fetchall()
        after_rows = con.execute(
            f"SELECT * FROM messages WHERE {base_where} AND seq_idx > ? ORDER BY timestamp ASC, seq_idx ASC LIMIT ?",
            [*params, around, half],
        ).fetchall()
        combined = list(reversed(before_rows)) + list(after_rows)
        has_older = len(before_rows) == half
        has_newer = len(after_rows) == half
        return {
            "items": [_row_to_msg(r) for r in combined],
            "has_older": has_older,
            "has_newer": has_newer,
        }

    if before is not None:
        clauses.append("seq_idx < ?")
        params.append(before)
        where = " AND ".join(clauses)
        rows = con.execute(
            f"SELECT * FROM messages WHERE {where} ORDER BY timestamp DESC, seq_idx DESC LIMIT ?",
            [*params, limit + 1],
        ).fetchall()
        has_older = len(rows) > limit
        rows = list(reversed(rows[:limit]))
        return {"items": [_row_to_msg(r) for r in rows], "has_older": has_older, "has_newer": True}

    if after is not None:
        clauses.append("seq_idx > ?")
        params.append(after)
        where = " AND ".join(clauses)
        rows = con.execute(
            f"SELECT * FROM messages WHERE {where} ORDER BY timestamp ASC, seq_idx ASC LIMIT ?",
            [*params, limit + 1],
        ).fetchall()
        has_newer = len(rows) > limit
        rows = rows[:limit]
        return {"items": [_row_to_msg(r) for r in rows], "has_older": True, "has_newer": has_newer}

    # Default: latest messages
    where = " AND ".join(clauses)
    rows = con.execute(
        f"SELECT * FROM messages WHERE {where} ORDER BY timestamp DESC, seq_idx DESC LIMIT ?",
        [*params, limit + 1],
    ).fetchall()
    has_older = len(rows) > limit
    rows = list(reversed(rows[:limit]))
    return {"items": [_row_to_msg(r) for r in rows], "has_older": has_older, "has_newer": False}


@router.get("/locate-quote")
def locate_quote(
    conv_id: str = Query(...),
    msg_id: str | None = Query(None),
    msg_seq: int | None = Query(None),
    quoted_ts: int | None = Query(None),
    quoted_text: str | None = Query(None),
    quoted_sender_qq: str | None = Query(None),
    before_seq_idx: int | None = Query(None),
):
    con = _require_db()

    # 1. Exact msg_id match (highest confidence for NTQQ snowflake IDs)
    if msg_id:
        row = con.execute(
            "SELECT seq_idx FROM messages WHERE conv_id = ? AND msg_id = ? LIMIT 1",
            (conv_id, msg_id),
        ).fetchone()
        if row is not None:
            return {"found": True, "seq_idx": row["seq_idx"], "method": "msg_id"}

    # 2. msg_seq match ONLY when timestamp also agrees (avoids cross-year seq collisions)
    if msg_seq is not None and msg_seq > 0:
        if quoted_ts and quoted_ts > 0:
            row = con.execute(
                """
                SELECT seq_idx FROM messages
                WHERE conv_id = ? AND msg_seq = ? AND ABS(timestamp - ?) <= 5
                ORDER BY ABS(timestamp - ?) ASC
                LIMIT 1
                """,
                (conv_id, msg_seq, quoted_ts, quoted_ts),
            ).fetchone()
        elif before_seq_idx is not None:
            row = con.execute(
                """
                SELECT seq_idx FROM messages
                WHERE conv_id = ? AND msg_seq = ? AND seq_idx < ?
                ORDER BY seq_idx DESC
                LIMIT 1
                """,
                (conv_id, msg_seq, before_seq_idx),
            ).fetchone()
        else:
            row = None
        if row is not None:
            return {"found": True, "seq_idx": row["seq_idx"], "method": "msg_seq"}

    # 3. Timestamp (+/- 2s) + quoted text / sender tie-breaker (handles legacy migrated quotes)
    if quoted_ts and quoted_ts > 0:
        if before_seq_idx is not None:
            cands = con.execute(
                """
                SELECT seq_idx, timestamp, search_text, sender_qq
                FROM messages
                WHERE conv_id = ? AND timestamp BETWEEN ? AND ? AND seq_idx < ?
                ORDER BY ABS(timestamp - ?) ASC, seq_idx DESC
                LIMIT 15
                """,
                (conv_id, quoted_ts - 2, quoted_ts + 2, before_seq_idx, quoted_ts),
            ).fetchall()
        else:
            cands = con.execute(
                """
                SELECT seq_idx, timestamp, search_text, sender_qq
                FROM messages
                WHERE conv_id = ? AND timestamp BETWEEN ? AND ?
                ORDER BY ABS(timestamp - ?) ASC, seq_idx DESC
                LIMIT 15
                """,
                (conv_id, quoted_ts - 2, quoted_ts + 2, quoted_ts),
            ).fetchall()

        if cands:
            q_txt = (quoted_text or "").strip()
            if q_txt:
                needle = q_txt[:24]
                for c in cands:
                    if needle in (c["search_text"] or ""):
                        return {"found": True, "seq_idx": c["seq_idx"], "method": "ts_text"}
            if quoted_sender_qq:
                for c in cands:
                    if c["sender_qq"] and str(c["sender_qq"]) == str(quoted_sender_qq):
                        return {"found": True, "seq_idx": c["seq_idx"], "method": "ts_sender"}
            return {"found": True, "seq_idx": cands[0]["seq_idx"], "method": "ts_only"}

    return {"found": False, "seq_idx": None, "method": None}
