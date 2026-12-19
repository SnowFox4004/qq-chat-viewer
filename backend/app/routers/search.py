"""Full-text search (FTS5 trigram + LIKE fallback for 1-2 char Chinese queries)."""

from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from ..state import state

router = APIRouter(prefix="/api/search", tags=["search"])


def _require_db():
    con = state.get_db()
    if con is None:
        raise HTTPException(status_code=503, detail="尚未建立聊天记录索引，请先导入数据")
    return con


@router.get("")
def search_messages(
    q: str = Query(..., min_length=1),
    conv_id: str | None = Query(None),
    msg_type: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    limit: int = Query(80, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    con = _require_db()
    term = q.strip()
    if not term:
        return {"total": 0, "items": []}

    extra_clauses = []
    extra_params: list = []
    if conv_id:
        extra_clauses.append("m.conv_id = ?")
        extra_params.append(conv_id)
    if msg_type and msg_type != "all":
        extra_clauses.append("m.types_mask LIKE ?")
        extra_params.append(f"%,{msg_type},%")
    if date_from:
        extra_clauses.append("m.date_str >= ?")
        extra_params.append(date_from)
    if date_to:
        extra_clauses.append("m.date_str <= ?")
        extra_params.append(date_to)

    # SQLite FTS5 trigram requires >= 3 characters; for 1-2 chars fall back to indexed LIKE
    if len(term) >= 3:
        escaped = term.replace('"', '""')
        match_expr = f'"{escaped}"'
        where = " ".join(f"AND {c}" for c in extra_clauses)
        total = con.execute(
            f"""
            SELECT COUNT(*)
            FROM messages_fts f
            JOIN messages m ON m.seq_idx = f.rowid
            WHERE messages_fts MATCH ? {where}
            """,
            [match_expr, *extra_params],
        ).fetchone()[0]
        rows = con.execute(
            f"""
            SELECT m.seq_idx, m.conv_id, m.timestamp, m.date_str,
                   m.sender_name, m.is_self, m.primary_type, m.search_text, m.preview_text,
                   c.title AS conv_title
            FROM messages_fts f
            JOIN messages m ON m.seq_idx = f.rowid
            LEFT JOIN conversations c ON c.id = m.conv_id
            WHERE messages_fts MATCH ? {where}
            ORDER BY m.timestamp DESC
            LIMIT ? OFFSET ?
            """,
            [match_expr, *extra_params, limit, offset],
        ).fetchall()
    else:
        like = f"%{term}%"
        where = " ".join(f"AND {c}" for c in extra_clauses)
        total = con.execute(
            f"SELECT COUNT(*) FROM messages m WHERE m.search_text LIKE ? {where}",
            [like, *extra_params],
        ).fetchone()[0]
        rows = con.execute(
            f"""
            SELECT m.seq_idx, m.conv_id, m.timestamp, m.date_str,
                   m.sender_name, m.is_self, m.primary_type, m.search_text, m.preview_text,
                   c.title AS conv_title
            FROM messages m
            LEFT JOIN conversations c ON c.id = m.conv_id
            WHERE m.search_text LIKE ? {where}
            ORDER BY m.timestamp DESC
            LIMIT ? OFFSET ?
            """,
            [like, *extra_params, limit, offset],
        ).fetchall()

    return {
        "total": total,
        "items": [dict(r) for r in rows],
    }
