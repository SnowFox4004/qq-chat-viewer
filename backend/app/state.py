"""Shared application state holding config, read-only index DB handle, and media resolver."""

from __future__ import annotations

import json
import sqlite3
import threading
from typing import Any

from .config import ViewerConfig, load_config, save_config
from .db import open_index_ro
from .indexer import import_manager
from .media import MediaResolver


class AppState:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self.config: ViewerConfig = load_config()
        self.resolver: MediaResolver = MediaResolver(self.config)
        self._con: sqlite3.Connection | None = None
        import_manager.set_on_complete(self._on_import_swap)

    def _on_import_swap(self, pre_swap: bool) -> None:
        if pre_swap:
            self.close_db()
        else:
            # Refresh resolver with latest config
            with self._lock:
                self.resolver = MediaResolver(self.config)

    def close_db(self) -> None:
        with self._lock:
            if self._con is not None:
                try:
                    self._con.close()
                except Exception:
                    pass
                self._con = None

    def get_db(self) -> sqlite3.Connection | None:
        db_path = self.config.index_db_path
        if not db_path.is_file():
            return None
        with self._lock:
            if self._con is None:
                self._con = open_index_ro(db_path)
            return self._con

    def update_config(self, new_cfg: ViewerConfig) -> ViewerConfig:
        save_config(new_cfg)
        with self._lock:
            self.config = new_cfg
            self.resolver = MediaResolver(new_cfg)
            if self._con is not None:
                try:
                    self._con.close()
                except Exception:
                    pass
                self._con = None
        return new_cfg

    def get_index_summary(self) -> dict[str, Any]:
        con = self.get_db()
        if con is None:
            return {"indexed": False, "imported_at": None, "stats": None}
        try:
            rows = dict(con.execute("SELECT key, value FROM meta").fetchall())
            stats = json.loads(rows["stats_json"]) if "stats_json" in rows else None
            return {
                "indexed": True,
                "imported_at": rows.get("imported_at"),
                "stats": stats,
                "db_size_bytes": self.config.index_db_path.stat().st_size,
            }
        except Exception:
            return {"indexed": False, "imported_at": None, "stats": None}


state = AppState()
