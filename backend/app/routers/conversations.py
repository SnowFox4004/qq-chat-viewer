"""Conversations, members, calendar daily stats, and media gallery endpoints."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from ..state import state

router = APIRouter(prefix="/api/conversations", tags=["conversations"])


def _require_db():
    con = state.get_db()
    if con is None:
        raise HTTPException(status_code=503, detail="尚未建立聊天记录索引，请先导入数据")
    return con


@router.get("")
def list_conversations(
    conv_type: str | None = Query(None, description="c2c | group | dataline"),
    q: str | None = Query(None, description="Filter by title or QQ number"),
):
    con = _require_db()
    clauses = []
    params: list = []
    if conv_type and conv_type in ("c2c", "group", "dataline"):
        clauses.append("conv_type = ?")
        params.append(conv_type)
    if q and q.strip():
        like = f"%{q.strip()}%"
        clauses.append("(title LIKE ? OR nickname LIKE ? OR remark LIKE ? OR peer_qq LIKE ?)")
        params.extend([like, like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = con.execute(
        f"""
        SELECT * FROM conversations
        {where}
        ORDER BY COALESCE(last_ts, 0) DESC, message_count DESC
        """,
        params,
    ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.get("/{conv_id:path}/members")
def get_members(conv_id: str):
    con = _require_db()
    rows = con.execute(
        "SELECT * FROM members WHERE conv_id = ? ORDER BY is_self DESC, is_owner DESC, display_name ASC",
        (conv_id,),
    ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.get("/{conv_id:path}/daily-stats")
def get_daily_stats(conv_id: str):
    con = _require_db()
    rows = con.execute(
        "SELECT date_str, msg_count, first_seq_idx FROM daily_stats WHERE conv_id = ? ORDER BY date_str ASC",
        (conv_id,),
    ).fetchall()
    return {"items": [dict(r) for r in rows]}


@router.get("/{conv_id:path}/media/around")
def get_conversation_media_around(
    conv_id: str,
    seq_idx: int | None = Query(None, description="Anchor message seq_idx"),
    md5: str | None = Query(None, description="Optional anchor image MD5"),
    filename: str | None = Query(None, description="Optional anchor video filename"),
    anchor_id: int | None = Query(None, description="Direct media_index.id anchor for incremental paging"),
    direction: str = Query("around", description="around | prev | next"),
    scope: str = Query("auto", description="auto | photo_video | sticker | all"),
    limit: int = Query(30, ge=1, le=100),
):
    """Fetch nearby available photos/videos or stickers in chronological order for Lightbox swiping."""
    con = _require_db()

    all_visual_cond = (
        "((media_type = 'image' AND md5 IS NOT NULL AND md5 != '') "
        "OR (media_type = 'video' AND filename IS NOT NULL AND filename != ''))"
    )
    scope_conds = {
        "photo_video": (
            "((media_type = 'image' AND is_sticker = 0 AND md5 IS NOT NULL AND md5 != '') "
            "OR (media_type = 'video' AND filename IS NOT NULL AND filename != ''))"
        ),
        "sticker": "(media_type = 'image' AND is_sticker = 1 AND md5 IS NOT NULL AND md5 != '')",
        "all": all_visual_cond,
    }

    # Locate anchor row (id, media_type, is_sticker)
    anchor_row = None
    if anchor_id is not None:
        anchor_row = con.execute(
            "SELECT id, media_type, is_sticker FROM media_index WHERE conv_id = ? AND id = ? LIMIT 1",
            (conv_id, anchor_id),
        ).fetchone()
    elif seq_idx is not None:
        if md5:
            anchor_row = con.execute(
                """
                SELECT id, media_type, is_sticker FROM media_index
                WHERE conv_id = ? AND media_type = 'image' AND available = 1
                  AND msg_seq_idx = ? AND UPPER(md5) = UPPER(?)
                LIMIT 1
                """,
                (conv_id, seq_idx, md5),
            ).fetchone()
        if anchor_row is None and filename:
            anchor_row = con.execute(
                """
                SELECT id, media_type, is_sticker FROM media_index
                WHERE conv_id = ? AND media_type = 'video' AND available = 1
                  AND msg_seq_idx = ? AND filename = ?
                LIMIT 1
                """,
                (conv_id, seq_idx, filename),
            ).fetchone()
        if anchor_row is None:
            anchor_row = con.execute(
                f"""
                SELECT id, media_type, is_sticker FROM media_index
                WHERE conv_id = ? AND available = 1 AND {all_visual_cond}
                  AND msg_seq_idx >= ?
                ORDER BY msg_seq_idx ASC, id ASC
                LIMIT 1
                """,
                (conv_id, seq_idx),
            ).fetchone()
        if anchor_row is None:
            anchor_row = con.execute(
                f"""
                SELECT id, media_type, is_sticker FROM media_index
                WHERE conv_id = ? AND available = 1 AND {all_visual_cond}
                ORDER BY msg_seq_idx DESC, id DESC
                LIMIT 1
                """,
                (conv_id,),
            ).fetchone()

    if anchor_row is None:
        eff = scope if scope in scope_conds else "photo_video"
        return {
            "items": [],
            "current_index": -1,
            "has_prev": False,
            "has_next": False,
            "effective_scope": eff,
        }

    aid = anchor_row["id"]
    if scope in scope_conds:
        effective_scope = scope
    else:
        effective_scope = (
            "sticker"
            if anchor_row["media_type"] == "image" and int(anchor_row["is_sticker"] or 0) == 1
            else "photo_video"
        )

    cond = scope_conds[effective_scope]
    base_sql = f"""
        SELECT id, msg_seq_idx, timestamp, date_str, media_type, md5, filename, width, height, duration, is_sticker
        FROM media_index
        WHERE conv_id = ? AND available = 1 AND {cond}
    """

    if direction == "prev":
        rows = con.execute(
            f"{base_sql} AND id < ? ORDER BY id DESC LIMIT ?",
            (conv_id, aid, limit + 1),
        ).fetchall()
        has_prev = len(rows) > limit
        items = [dict(r) for r in reversed(rows[:limit])]
        return {
            "items": items,
            "current_index": -1,
            "has_prev": has_prev,
            "has_next": True,
            "effective_scope": effective_scope,
        }

    if direction == "next":
        rows = con.execute(
            f"{base_sql} AND id > ? ORDER BY id ASC LIMIT ?",
            (conv_id, aid, limit + 1),
        ).fetchall()
        has_next = len(rows) > limit
        items = [dict(r) for r in rows[:limit]]
        return {
            "items": items,
            "current_index": -1,
            "has_prev": True,
            "has_next": has_next,
            "effective_scope": effective_scope,
        }

    # direction == "around"
    before_rows = con.execute(
        f"{base_sql} AND id <= ? ORDER BY id DESC LIMIT ?",
        (conv_id, aid, limit + 1),
    ).fetchall()
    has_prev = len(before_rows) > limit
    before_items = [dict(r) for r in reversed(before_rows[:limit])]

    after_rows = con.execute(
        f"{base_sql} AND id > ? ORDER BY id ASC LIMIT ?",
        (conv_id, aid, limit + 1),
    ).fetchall()
    has_next = len(after_rows) > limit
    after_items = [dict(r) for r in after_rows[:limit]]

    items = before_items + after_items
    if items:
        cur_idx = next((i for i, it in enumerate(items) if it["id"] == aid), None)
        if cur_idx is None:
            # Anchor didn't match the manually switched scope; pick nearest item
            cur_idx = max(0, len(before_items) - 1) if before_items else 0
    else:
        cur_idx = -1

    return {
        "items": items,
        "current_index": cur_idx,
        "has_prev": has_prev,
        "has_next": has_next,
        "effective_scope": effective_scope,
    }


@router.get("/{conv_id:path}/media")
def get_conversation_media(
    conv_id: str,
    media_type: str = Query("image", description="image | video | file | voice"),
    available_only: bool = Query(False),
    offset: int = Query(0, ge=0),
    limit: int = Query(120, ge=1, le=500),
):
    con = _require_db()
    clauses = ["conv_id = ?", "media_type = ?"]
    params: list = [conv_id, media_type]
    if available_only:
        clauses.append("available = 1")
    where = " AND ".join(clauses)
    total = con.execute(f"SELECT COUNT(*) FROM media_index WHERE {where}", params).fetchone()[0]
    rows = con.execute(
        f"""
        SELECT * FROM media_index
        WHERE {where}
        ORDER BY timestamp DESC, id DESC
        LIMIT ? OFFSET ?
        """,
        [*params, limit, offset],
    ).fetchall()
    return {"total": total, "items": [dict(r) for r in rows]}


@router.get("/{conv_id:path}/type-counts")
def get_type_counts(conv_id: str):
    con = _require_db()
    rows = con.execute(
        """
        SELECT primary_type, COUNT(*) AS cnt
        FROM messages
        WHERE conv_id = ?
        GROUP BY primary_type
        ORDER BY cnt DESC
        """,
        (conv_id,),
    ).fetchall()
    return {"counts": {r["primary_type"]: r["cnt"] for r in rows}}
