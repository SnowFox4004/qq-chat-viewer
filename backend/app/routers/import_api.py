"""Data-source configuration, diagnostics, native folder picker, and live import progress endpoints."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from ..config import ViewerConfig, inspect_sources, validate_config_fields
from ..indexer import import_manager
from ..state import state

router = APIRouter(prefix="/api/import", tags=["import"])


class BrowseFolderRequest(BaseModel):
    initial_dir: str | None = None
    title: str = "选择目录"


@router.get("/overview")
def get_overview():
    validation = validate_config_fields(state.config)
    return {
        "config": state.config.model_dump(),
        "defaults": ViewerConfig().model_dump(),
        "sources": validation["sources"],
        "validation": validation,
        "index": state.get_index_summary(),
        "job": import_manager.get_status(),
    }


@router.post("/validate")
def validate_config(cfg: ViewerConfig):
    return validate_config_fields(cfg)


@router.post("/browse-folder")
def browse_folder(req: BrowseFolderRequest):
    """Open a native OS folder selection dialog in an isolated child process."""
    initial = ""
    if req.initial_dir:
        resolved = state.config.resolve(req.initial_dir)
        if resolved and resolved.is_dir():
            initial = str(resolved)
        elif resolved and resolved.parent.is_dir():
            initial = str(resolved.parent)

    script = (
        "import sys, tkinter as tk\n"
        "from tkinter import filedialog\n"
        "root = tk.Tk()\n"
        "root.withdraw()\n"
        "root.attributes('-topmost', True)\n"
        "root.update()\n"
        "chosen = filedialog.askdirectory(title=sys.argv[1], initialdir=sys.argv[2] or None, mustexist=True)\n"
        "root.destroy()\n"
        "if chosen:\n"
        "    sys.stdout.write(chosen)\n"
    )
    try:
        proc = subprocess.run(
            [sys.executable, "-c", script, req.title, initial],
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=180,
        )
    except subprocess.TimeoutExpired:
        return {"cancelled": True, "path": None}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"无法打开目录选择框：{exc}")

    if proc.returncode != 0:
        raise HTTPException(
            status_code=400,
            detail="当前环境不支持系统目录选择弹窗（如无桌面环境的服务器），请直接手动输入路径",
        )

    chosen = (proc.stdout or "").strip()
    if not chosen:
        return {"cancelled": True, "path": None}
    return {"cancelled": False, "path": str(Path(chosen))}


@router.put("/config")
def update_config(cfg: ViewerConfig):
    validation = validate_config_fields(cfg)
    if not validation["can_save"]:
        first_err = next(
            (f"{k}: {v['message']}" for k, v in validation["fields"].items() if v["status"] == "error"),
            "路径配置存在错误，请先修正后再保存",
        )
        raise HTTPException(status_code=400, detail=first_err)
    saved = state.update_config(cfg)
    return {
        "config": saved.model_dump(),
        "sources": validation["sources"],
        "validation": validation,
    }


@router.post("/start")
def start_import():
    if import_manager.is_running():
        raise HTTPException(status_code=409, detail="当前已有导入任务正在运行")
    sources = inspect_sources(state.config)
    if not sources["ready_to_import"]:
        raise HTTPException(
            status_code=400,
            detail="数据源未就绪：请确认数据库目录包含 nt_msg.db，且 QQNT_Export 解析库路径有效",
        )
    started = import_manager.start(state.config)
    if not started:
        raise HTTPException(status_code=409, detail="无法启动导入任务")
    return {"ok": True, "job": import_manager.get_status()}


@router.get("/status")
def get_import_status():
    return import_manager.get_status()


@router.post("/cancel")
def cancel_import():
    ok = import_manager.cancel()
    return {"ok": ok, "job": import_manager.get_status()}
