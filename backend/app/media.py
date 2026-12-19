"""Local media resolution for QQNT chat history:
- Images & stickers (CRC64 across chatraw -> chatimg -> chatthumb(_hd) -> chatthumb + fallback QQImages)
- Voice PTT (with on-demand Tencent SILK -> WAV transcoding & disk cache)
- Shortvideos & covers
- Received files
- Local avatars
"""

from __future__ import annotations

import hashlib
import logging
import mimetypes
import os
import zipfile
from functools import lru_cache
from pathlib import Path
from typing import Optional

from .config import ViewerConfig

logger = logging.getLogger(__name__)

SILK_MAGIC = b"#!SILK_V3"
VOICE_SUFFIXES = (".amr", ".slk", ".silk", ".wav", ".mp3", ".m4a")
VIDEO_SUFFIXES = (".mp4", ".mov", ".mkv", ".webm", ".avi")
IMAGE_SUFFIXES = (".jpg", ".jpeg", ".png", ".gif", ".webp", ".bmp")


@lru_cache(maxsize=1)
def _qq_crc64_table() -> tuple[int, ...]:
    table = [0] * 256
    for i in range(256):
        value = i
        for _ in range(8):
            value = (value >> 1 ^ -7661587058870466123) if (value & 1) else (value >> 1)
        table[i] = value
    return tuple(table)


def qq_crc64(raw_str: str) -> int:
    table = _qq_crc64_table()
    value = -1
    for ch in raw_str:
        value = table[(ord(ch) ^ value) & 255] ^ (value >> 8)
    return value


def sniff_image_mime(path: Path) -> str:
    """Detect real image MIME type via magic bytes (important for GIF/WebP stickers)."""
    try:
        with path.open("rb") as f:
            header = f.read(16)
    except OSError:
        return "image/jpeg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if header.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if header.startswith(b"RIFF") and header[8:12] == b"WEBP":
        return "image/webp"
    if header.startswith(b"BM"):
        return "image/bmp"
    if header.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    return "image/jpeg"


def is_animated_image(path: Path, mime: str) -> bool:
    if mime == "image/gif":
        return True
    if mime == "image/webp":
        try:
            with path.open("rb") as f:
                data = f.read(64)
            return b"ANIM" in data or b"VP8X" in data
        except OSError:
            return False
    return False


class MediaResolver:
    """Stateless-friendly media locator with lightweight directory indexes."""

    def __init__(self, cfg: ViewerConfig):
        self.cfg = cfg
        self._ptt_index: dict[str, Path] | None = None
        self._video_index: dict[str, Path] | None = None
        self._file_index: dict[str, Path] | None = None
        self._sysface_zips: list[Path] | None = None
        self._sysface_dirs: list[Path] | None = None
        self._sysface_cache: dict[int, tuple[bytes, str] | None] = {}

    def resolve_image(self, md5: str) -> tuple[Optional[Path], Optional[str]]:
        """Locate image/sticker file by 32-char MD5.

        Returns (path, tier) where tier is one of:
        'chatraw', 'chatimg', 'chatthumb_hd', 'chatthumb', 'fallback_raw', ...
        """
        norm = (md5 or "").strip().upper()
        if len(norm) != 32:
            return None, None

        pic_root = self.cfg.resolved_pic_path
        if pic_root and pic_root.is_dir():
            for folder in ("chatraw", "chatimg"):
                fn = f"Cache_{qq_crc64(f'{folder}:{norm}'):x}"
                cand = pic_root / folder / fn[-3:] / fn
                if cand.is_file():
                    return cand, folder

            thumb_fn = f"Cache_{qq_crc64(f'chatthumb:{norm}'):x}"
            thumb_dir = pic_root / "chatthumb" / thumb_fn[-3:]
            hd_cand = thumb_dir / f"{thumb_fn}_hd"
            if hd_cand.is_file():
                return hd_cand, "chatthumb_hd"
            std_cand = thumb_dir / thumb_fn
            if std_cand.is_file():
                return std_cand, "chatthumb"

        # Fallback: flattened QQImages folder (Cache_<hex>.jpg etc.)
        fb_root = self.cfg.resolved_fallback_pic_path
        if fb_root and fb_root.is_dir():
            for folder in ("chatraw", "chatimg"):
                fn = f"Cache_{qq_crc64(f'{folder}:{norm}'):x}"
                for suffix in ("", ".jpg", ".png", ".gif", ".webp"):
                    cand = fb_root / folder / f"{fn}{suffix}"
                    if cand.is_file():
                        return cand, f"fallback_{folder}"
            thumb_fn = f"Cache_{qq_crc64(f'chatthumb:{norm}'):x}"
            for name in (f"{thumb_fn}_hd.jpg", f"{thumb_fn}_hd", f"{thumb_fn}.jpg", thumb_fn):
                cand = fb_root / "chatthumb" / name
                if cand.is_file():
                    return cand, "fallback_chatthumb"

        return None, None

    def _build_ptt_index(self) -> dict[str, Path]:
        if self._ptt_index is not None:
            return self._ptt_index
        idx: dict[str, Path] = {}
        root = self.cfg.resolved_ptt_path
        if root and root.is_dir():
            for dirpath, _, files in os.walk(root):
                base = Path(dirpath)
                for fn in files:
                    p = base / fn
                    low = fn.casefold()
                    idx.setdefault(low, p)
                    stem = p.stem.casefold()
                    idx.setdefault(stem, p)
        self._ptt_index = idx
        return idx

    def resolve_voice(
        self,
        md5: str | None = None,
        filename: str | None = None,
        content_hash: str | None = None,
    ) -> Optional[Path]:
        idx = self._build_ptt_index()
        if not idx:
            return None

        candidates: list[str] = []
        if filename:
            base = filename.replace("\\", "/").rsplit("/", 1)[-1]
            candidates.append(base.casefold())
            candidates.append(Path(base).stem.casefold())
        for h in (md5, content_hash):
            norm = (h or "").strip().lower()
            if norm:
                candidates.append(norm)
                for ext in VOICE_SUFFIXES:
                    candidates.append(f"{norm}{ext}")

        for key in candidates:
            hit = idx.get(key)
            if hit and hit.is_file():
                return hit
        return None

    def get_playable_voice(
        self,
        md5: str | None = None,
        filename: str | None = None,
        content_hash: str | None = None,
    ) -> tuple[Optional[Path], str]:
        """Locate voice and transcode Tencent SILK to WAV if needed."""
        src = self.resolve_voice(md5=md5, filename=filename, content_hash=content_hash)
        if not src:
            return None, ""

        try:
            raw = src.read_bytes()
        except OSError:
            return None, ""

        # Already WAV / MP3 / M4A
        if raw.startswith(b"RIFF") and raw[8:12] == b"WAVE":
            return src, "audio/wav"
        if raw.startswith((b"ID3", b"\xff\xfb", b"\xff\xf3")):
            return src, "audio/mpeg"

        silk_idx = raw.find(SILK_MAGIC)
        if silk_idx >= 0:
            cache_key = hashlib.sha256(str(src).encode("utf-8")).hexdigest()[:24]
            wav_path = self.cfg.voice_cache_dir / f"{cache_key}.wav"
            if wav_path.is_file() and wav_path.stat().st_size > 44:
                return wav_path, "audio/wav"
            try:
                import pysilk

                silk_bytes = b"\x02" + raw[silk_idx:]
                wav_bytes = pysilk.decode(silk_bytes, to_wav=True, sample_rate=24000)
                if isinstance(wav_bytes, bytes) and wav_bytes.startswith(b"RIFF"):
                    tmp = wav_path.with_suffix(".wav.tmp")
                    tmp.write_bytes(wav_bytes)
                    tmp.replace(wav_path)
                    return wav_path, "audio/wav"
            except Exception as exc:
                logger.warning("Failed to transcode SILK %s: %s", src, exc)
                return None, ""

        mime = mimetypes.guess_type(src.name)[0] or "application/octet-stream"
        return src, mime

    def _build_video_index(self) -> dict[str, Path]:
        if self._video_index is not None:
            return self._video_index
        idx: dict[str, Path] = {}
        root = self.cfg.resolved_video_path
        if root and root.is_dir():
            for dirpath, _, files in os.walk(root):
                base = Path(dirpath)
                folder_key = base.name.casefold()
                for fn in files:
                    p = base / fn
                    low = fn.casefold()
                    idx.setdefault(low, p)
                    stem = p.stem.casefold()
                    idx.setdefault(stem, p)
                    ext = p.suffix.lower()
                    if ext in VIDEO_SUFFIXES:
                        idx.setdefault(f"vid:{folder_key}", p)
                        idx.setdefault(f"vid:{stem}", p)
                    elif ext in IMAGE_SUFFIXES:
                        idx.setdefault(f"cov:{folder_key}", p)
                        idx.setdefault(f"cov:{stem}", p)
        self._video_index = idx
        return idx

    def resolve_video(
        self,
        filename: str | None = None,
        cover_filename: str | None = None,
        want_cover: bool = False,
    ) -> Optional[Path]:
        idx = self._build_video_index()
        if not idx:
            return None

        prefix = "cov:" if want_cover else "vid:"
        raw_names = [cover_filename, filename] if want_cover else [filename, cover_filename]
        for raw in raw_names:
            if not raw:
                continue
            base = raw.replace("\\", "/").rsplit("/", 1)[-1]
            stem = Path(base).stem.casefold()
            # Try exact, prefixed stem, and stripped md5 token
            for key in (f"{prefix}{stem}", base.casefold(), stem):
                hit = idx.get(key)
                if hit and hit.is_file():
                    if want_cover and hit.suffix.lower() in VIDEO_SUFFIXES:
                        continue
                    if not want_cover and hit.suffix.lower() in IMAGE_SUFFIXES:
                        continue
                    return hit
        return None

    def _build_file_index(self) -> dict[str, Path]:
        if self._file_index is not None:
            return self._file_index
        idx: dict[str, Path] = {}
        root = self.cfg.resolved_file_path
        if root and root.is_dir():
            for dirpath, _, files in os.walk(root):
                base = Path(dirpath)
                for fn in files:
                    p = base / fn
                    idx.setdefault(fn.casefold(), p)
        self._file_index = idx
        return idx

    def resolve_file(self, filename: str | None = None) -> Optional[Path]:
        if not filename:
            return None
        idx = self._build_file_index()
        base = filename.replace("\\", "/").rsplit("/", 1)[-1].casefold()
        hit = idx.get(base)
        return hit if (hit and hit.is_file()) else None

    def resolve_avatar(
        self,
        uid: str | None = None,
        qq_num: str | None = None,
        is_group: bool = False,
    ) -> Optional[Path]:
        root = self.cfg.resolved_avatar_path
        if not root or not root.is_dir():
            return None

        # 1. Android MobileQQ head/_hd/ triple-UPPERCASE-MD5 layout:
        #    User:  head/_hd/{up3(qq)}.jpg_
        #    Group: head/_hd/troop_{up3(group)}.jpg_
        if qq_num:
            q = str(qq_num).strip()
            if q:
                def _md5_up(s: str) -> str:
                    return hashlib.md5(s.encode("utf-8")).hexdigest().upper()

                h_up = _md5_up(_md5_up(_md5_up(q) + q) + q)
                prefix = "troop_" if is_group else ""
                for base_dir in (root / "_hd", root):
                    if not base_dir.is_dir():
                        continue
                    for name in (
                        f"{prefix}{h_up}.jpg_",
                        f"{prefix.upper()}{h_up}.jpg_",
                        f"{prefix}{h_up}.jpg",
                        f"{prefix}{h_up}.png",
                    ):
                        cand = base_dir / name
                        if cand.is_file():
                            return cand

        # 2. QQNT triple-lowercase-MD5 layout (nt_data/avatar/{user|group}/<2>/<b_|s_><hash>)
        identity = str(qq_num).strip() if (is_group and qq_num) else (uid or "")
        if identity:
            def _md5_low(s: str) -> str:
                return hashlib.md5(s.encode("utf-8")).hexdigest()

            h = _md5_low(_md5_low(_md5_low(identity) + identity) + identity)
            bucket = h[:2]
            avatar_root = root / "avatar" if (root / "avatar").is_dir() else root
            scopes = ("group", "user") if is_group else ("user", "group")
            for scope in scopes:
                for prefix in ("b_", "s_"):
                    cand = avatar_root / scope / bucket / f"{prefix}{h}"
                    if cand.is_file():
                        return cand

        # 3. Direct <qq>.jpg fallback
        if qq_num:
            for ext in ("", ".jpg", ".png", ".webp"):
                cand = root / f"{qq_num}{ext}"
                if cand.is_file():
                    return cand

        return None

    def _discover_sysface_sources(self) -> tuple[list[Path], list[Path]]:
        if self._sysface_zips is not None and self._sysface_dirs is not None:
            return self._sysface_zips, self._sysface_dirs

        zips: list[Path] = []
        dirs: list[Path] = []
        seen: set[Path] = set()

        candidate_bases: list[Path] = []
        for p in (self.cfg.resolved_pic_path, self.cfg.resolved_avatar_path, self.cfg.resolved_ptt_path):
            if p:
                candidate_bases.append(p.parent / "emoji" / "res" / "nt_yellow_face_cache")
                candidate_bases.append(p.parent / "emoji")

        for base in candidate_bases:
            if not base.is_dir():
                continue
            try:
                resolved = base.resolve()
            except OSError:
                resolved = base
            if resolved in seen:
                continue
            seen.add(resolved)
            if (base / "sysface_res").is_dir():
                dirs.append(base / "sysface_res")
            for zp in sorted(base.glob("*.zip")):
                if zp.is_file():
                    zips.append(zp)

        self._sysface_zips = zips
        self._sysface_dirs = dirs
        return zips, dirs

    def resolve_sysface(self, emoji_id: int) -> tuple[Optional[bytes], str]:
        """Resolve QQ system yellow-face emoji (APNG -> GIF -> static PNG) from local MobileQQ cache."""
        if emoji_id in self._sysface_cache:
            cached = self._sysface_cache[emoji_id]
            return (cached[0], cached[1]) if cached is not None else (None, "")

        zips, dirs = self._discover_sysface_sources()
        candidates = (
            (f"apng/s{emoji_id}.png", "image/png"),
            (f"gif/s{emoji_id}.gif", "image/gif"),
            (f"static/s{emoji_id}.png", "image/png"),
        )

        # 1. Extracted directories
        for d in dirs:
            for rel, mime in candidates:
                cand = d / rel
                if cand.is_file():
                    try:
                        data = cand.read_bytes()
                        self._sysface_cache[emoji_id] = (data, mime)
                        return data, mime
                    except OSError:
                        pass

        # 2. Cached zip archives (e.g. nt_yellow_face_cache/<hash>.zip)
        for zp in zips:
            try:
                with zipfile.ZipFile(zp, "r") as zf:
                    names = set(zf.namelist())
                    for rel, mime in candidates:
                        entry = f"sysface_res/{rel}"
                        if entry in names:
                            data = zf.read(entry)
                            self._sysface_cache[emoji_id] = (data, mime)
                            return data, mime
            except (OSError, zipfile.BadZipFile):
                continue

        self._sysface_cache[emoji_id] = None
        return None, ""
