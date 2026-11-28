"""Tests for on-demand checksum recomputation (`GET /files-by-key/detail`).

The endpoint heads the object (existence + size guard), downloads its bytes and
hashes them. Here `get_file_metadata` and `get_object_bytes` are stubbed at the
service module; hashing runs for real.
"""

import hashlib
from datetime import UTC, datetime

import pytest

from app.config import settings
from app.service import files as files_service
from app.types import FileMetadata

TEXT_BYTES = b"hello, world\n"
# A fixed *past* upload time, distinct from "now", so the timestamp assertion
# below proves the real upload time is threaded through the recompute.
UPLOADED_AT = datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC)


def _fake_metadata(
    key: str,
    *,
    content_type: str = "text/plain",
    size_bytes: int = len(TEXT_BYTES),
) -> FileMetadata:
    return FileMetadata(
        key=key,
        filename=key.rsplit("/", 1)[-1],
        folder="uploads/",
        size_bytes=size_bytes,
        size_human=f"{size_bytes} B",
        content_type=content_type,
        uploaded_at=UPLOADED_AT,
        url=None,
    )


@pytest.mark.asyncio
async def test_detail_returns_checksums_for_text_file(client, monkeypatch):
    monkeypatch.setattr(
        files_service, "get_file_metadata", lambda key: _fake_metadata(key)
    )
    monkeypatch.setattr(files_service, "get_object_bytes", lambda key: TEXT_BYTES)

    resp = await client.get(
        "/files-by-key/detail", params={"key": "uploads/note.txt"}
    )

    assert resp.status_code == 200
    body = resp.json()
    assert body["md5"] == hashlib.md5(TEXT_BYTES).hexdigest()
    assert body["sha256"] == hashlib.sha256(TEXT_BYTES).hexdigest()
    assert body["extension"] == "txt"
    # The stored object's real upload time (head_object LastModified) is
    # threaded through the recompute — not the recompute wall-clock time.
    assert body["uploaded_at"].startswith("2026-01-02T03:04:05")


@pytest.mark.asyncio
async def test_detail_missing_file_returns_404(client, monkeypatch):
    monkeypatch.setattr(files_service, "get_file_metadata", lambda key: None)

    resp = await client.get(
        "/files-by-key/detail", params={"key": "uploads/gone.txt"}
    )

    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_detail_oversized_file_rejected_without_download(client, monkeypatch):
    def _boom(key):  # pragma: no cover - must never run
        raise AssertionError("oversized object must not be downloaded")

    monkeypatch.setattr(
        files_service,
        "get_file_metadata",
        lambda key: _fake_metadata(
            key, size_bytes=settings.max_file_size + 1
        ),
    )
    monkeypatch.setattr(files_service, "get_object_bytes", _boom)

    resp = await client.get(
        "/files-by-key/detail", params={"key": "uploads/huge.bin"}
    )

    assert resp.status_code == 413


def test_get_object_bytes_wraps_streaming_read_failure(monkeypatch):
    """A mid-stream read failure must become a RuntimeError, not escape.

    `get_object` can succeed while the body's `.read()` fails partway through a
    large download with a BotoCoreError (not a ClientError). The repo must wrap
    it so the runtime's RuntimeError->502 mapping holds instead of leaking a 500.
    """
    from botocore.exceptions import ResponseStreamingError

    from app.repo import b2_object

    class _Body:
        def read(self):
            raise ResponseStreamingError(error="connection reset mid-stream")

    class _Client:
        def get_object(self, **kwargs):
            return {"Body": _Body()}

    monkeypatch.setattr(b2_object, "get_s3_client", lambda: _Client())

    with pytest.raises(RuntimeError):
        b2_object.get_object_bytes("uploads/big.bin")


@pytest.mark.asyncio
async def test_text_preview_returns_capped_utf8(client, monkeypatch):
    """`GET /files-by-key/text` reads only the first TEXT_PREVIEW_MAX_BYTES (a range read)."""
    cap = files_service.TEXT_PREVIEW_MAX_BYTES
    body = b'{"model": "smollm2"}' + b" " * (cap + 10)
    calls: list[int | None] = []

    def fake_get(key, max_bytes=None):
        calls.append(max_bytes)
        return body[:max_bytes] if max_bytes else body

    monkeypatch.setattr(
        files_service,
        "get_file_metadata",
        lambda key: _fake_metadata(key, content_type="application/json", size_bytes=len(body)),
    )
    monkeypatch.setattr(files_service, "get_object_bytes", fake_get)

    resp = await client.get("/files-by-key/text", params={"key": "models/x/b2-manifest.json"})

    assert resp.status_code == 200
    data = resp.json()
    assert calls == [cap]
    assert data["text"].startswith('{"model": "smollm2"}')
    assert len(data["text"]) == cap
    assert data["truncated"] is True
    assert data["size_bytes"] == len(body)


@pytest.mark.asyncio
async def test_text_preview_missing_object_is_404(client, monkeypatch):
    monkeypatch.setattr(files_service, "get_file_metadata", lambda key: None)
    resp = await client.get("/files-by-key/text", params={"key": "models/missing.json"})
    assert resp.status_code == 404
