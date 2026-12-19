"""Media streaming endpoints with magic-byte MIME detection and Range support."""

from __future__ import annotations

import mimetypes
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, Response

from ..media import sniff_image_mime
from ..state import state

router = APIRouter(prefix="/api/media", tags=["media"])


@router.get("/image/{md5}")
def serve_image(md5: str):
    path, tier = state.resolver.resolve_image(md5)
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="Image not found in local cache")
    mime = sniff_image_mime(path)
    return FileResponse(
        path,
        media_type=mime,
        headers={
            "Cache-Control": "public, max-age=604800, immutable",
            "X-Media-Tier": tier or "unknown",
        },
    )


@router.get("/voice")
def serve_voice(
    md5: str | None = Query(None),
    filename: str | None = Query(None),
    content_hash: str | None = Query(None),
):
    path, mime = state.resolver.get_playable_voice(
        md5=md5, filename=filename, content_hash=content_hash
    )
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="Voice not found in local cache")
    return FileResponse(
        path,
        media_type=mime,
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.get("/video")
def serve_video(
    filename: str | None = Query(None),
    cover_filename: str | None = Query(None),
    cover: bool = Query(False),
):
    path = state.resolver.resolve_video(
        filename=filename, cover_filename=cover_filename, want_cover=cover
    )
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="Video not found in local cache")
    if cover:
        mime = sniff_image_mime(path)
    else:
        mime = mimetypes.guess_type(path.name)[0] or "video/mp4"
    return FileResponse(
        path,
        media_type=mime,
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.get("/file")
def serve_file(filename: str = Query(...)):
    path = state.resolver.resolve_file(filename)
    if not path or not path.is_file():
        raise HTTPException(status_code=404, detail="File not found in local cache")
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    encoded = quote(Path(filename).name)
    return FileResponse(
        path,
        media_type=mime,
        headers={"Content-Disposition": f"attachment; filename*=UTF-8''{encoded}"},
    )


@router.get("/avatar")
def serve_avatar(
    uid: str | None = Query(None),
    qq: str | None = Query(None),
    group: bool = Query(False),
):
    path = state.resolver.resolve_avatar(uid=uid, qq_num=qq, is_group=group)
    if not path or not path.is_file():
        return Response(status_code=404)
    mime = sniff_image_mime(path)
    return FileResponse(
        path,
        media_type=mime,
        headers={"Cache-Control": "public, max-age=86400"},
    )


@router.get("/sysface/{emoji_id}")
def serve_sysface(emoji_id: int):
    data, mime = state.resolver.resolve_sysface(emoji_id)
    if not data:
        return Response(status_code=404)
    return Response(
        content=data,
        media_type=mime,
        headers={"Cache-Control": "public, max-age=2592000, immutable"},
    )
