"""Database helpers for viewer_index.db (SQLite + FTS5)."""

from __future__ import annotations

import sqlite3
from pathlib import Path


def open_index_ro(db_path: Path) -> sqlite3.Connection:
    con = sqlite3.connect(f"file:{db_path.as_posix()}?mode=ro", uri=True, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA cache_size=-32768")
    return con


def init_index_schema(con: sqlite3.Connection) -> None:
    con.executescript(
        """
        CREATE TABLE IF NOT EXISTS meta (
            key TEXT PRIMARY KEY,
            value TEXT
        );

        CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY,
            conv_type TEXT NOT NULL,           -- 'c2c' | 'group' | 'dataline'
            peer_qq TEXT,
            peer_uid TEXT,
            title TEXT NOT NULL,
            nickname TEXT,
            remark TEXT,
            avatar_url TEXT,
            message_count INTEGER NOT NULL DEFAULT 0,
            first_ts INTEGER,
            last_ts INTEGER,
            last_preview TEXT,
            last_sender TEXT,
            image_count INTEGER NOT NULL DEFAULT 0,
            voice_count INTEGER NOT NULL DEFAULT 0,
            video_count INTEGER NOT NULL DEFAULT 0,
            file_count INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS members (
            conv_id TEXT NOT NULL,
            member_id TEXT NOT NULL,           -- uid or fallback
            qq_num TEXT,
            display_name TEXT NOT NULL,
            nickname TEXT,
            remark TEXT,
            group_nickname TEXT,
            avatar_url TEXT,
            is_self INTEGER NOT NULL DEFAULT 0,
            is_owner INTEGER NOT NULL DEFAULT 0,
            is_admin INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (conv_id, member_id)
        );

        CREATE TABLE IF NOT EXISTS messages (
            seq_idx INTEGER PRIMARY KEY AUTOINCREMENT,
            conv_id TEXT NOT NULL,
            msg_id TEXT,
            msg_seq INTEGER,
            timestamp INTEGER NOT NULL,
            date_str TEXT NOT NULL,            -- YYYY-MM-DD (local time)
            sender_id TEXT NOT NULL,
            sender_qq TEXT,
            sender_name TEXT,
            is_self INTEGER NOT NULL DEFAULT 0,
            primary_type TEXT NOT NULL,        -- text|image|voice|video|file|quote|forward|notice|emoji|card|call|mixed|other
            types_mask TEXT NOT NULL,          -- comma-separated e.g. ',text,image,'
            search_text TEXT NOT NULL DEFAULT '',
            preview_text TEXT NOT NULL DEFAULT '',
            elements_json TEXT NOT NULL,
            reactions_json TEXT NOT NULL DEFAULT '[]',
            quoted_msg_id TEXT,
            quoted_msg_seq INTEGER
        );

        CREATE INDEX IF NOT EXISTS idx_msg_conv_ts ON messages(conv_id, timestamp, seq_idx);
        CREATE INDEX IF NOT EXISTS idx_msg_conv_date ON messages(conv_id, date_str);
        CREATE INDEX IF NOT EXISTS idx_msg_conv_msgid ON messages(conv_id, msg_id);
        CREATE INDEX IF NOT EXISTS idx_msg_conv_msgseq ON messages(conv_id, msg_seq);
        CREATE INDEX IF NOT EXISTS idx_msg_conv_type ON messages(conv_id, primary_type);

        CREATE TABLE IF NOT EXISTS daily_stats (
            conv_id TEXT NOT NULL,
            date_str TEXT NOT NULL,
            msg_count INTEGER NOT NULL,
            first_seq_idx INTEGER NOT NULL,
            PRIMARY KEY (conv_id, date_str)
        );

        CREATE TABLE IF NOT EXISTS media_index (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conv_id TEXT NOT NULL,
            msg_seq_idx INTEGER NOT NULL,
            timestamp INTEGER NOT NULL,
            date_str TEXT NOT NULL,
            month_str TEXT NOT NULL,           -- YYYY-MM
            media_type TEXT NOT NULL,          -- image|video|file|voice
            md5 TEXT,
            filename TEXT,
            width INTEGER,
            height INTEGER,
            size_bytes INTEGER,
            duration INTEGER,
            is_sticker INTEGER NOT NULL DEFAULT 0,
            is_flash INTEGER NOT NULL DEFAULT 0,
            available INTEGER NOT NULL DEFAULT 0,
            tier TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_media_conv_type ON media_index(conv_id, media_type, timestamp DESC);

        CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(
            search_text,
            conv_id UNINDEXED,
            tokenize='trigram'
        );
        """
    )
    con.commit()
