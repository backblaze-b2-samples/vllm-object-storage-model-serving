"""B2 storage adapter for published model revisions.

Every call goes through the boto3 clients in `b2_client` (custom user agent,
regional S3 endpoint). Keys are always built and validated by the service layer
via `app.types.model_keys`; this module never invents a key.
"""

import hashlib
import json
import mimetypes
from collections.abc import Callable
from pathlib import Path

from boto3.s3.transfer import TransferConfig
from botocore.exceptions import BotoCoreError, ClientError

from app.config import settings
from app.repo.b2_client import get_read_s3_client, get_s3_client
from app.repo.list_cache import invalidate as _invalidate_list_cache

# Managed multipart: files above 64 MiB are split into 64 MiB parts uploaded
# four at a time. B2's minimum part size is 5 MB, so this is well inside it.
_TRANSFER = TransferConfig(
    multipart_threshold=64 * 1024 * 1024,
    multipart_chunksize=64 * 1024 * 1024,
    max_concurrency=4,
    use_threads=True,
)
_HASH_CHUNK = 8 * 1024 * 1024


class StorageError(RuntimeError):
    """Any B2 failure surfaced from this adapter."""


def _not_found(e: ClientError) -> bool:
    return e.response.get("Error", {}).get("Code", "") in ("404", "NoSuchKey", "NotFound")


def upload_file(
    local_path: Path,
    key: str,
    on_bytes: Callable[[int], None] | None = None,
) -> None:
    """Upload one local file with boto3's managed (multipart) transfer."""
    content_type = mimetypes.guess_type(str(local_path))[0] or "application/octet-stream"
    try:
        get_s3_client().upload_file(
            str(local_path),
            settings.b2_bucket_name,
            key,
            ExtraArgs={"ContentType": content_type},
            Config=_TRANSFER,
            Callback=on_bytes,
        )
    except (ClientError, BotoCoreError) as e:
        raise StorageError(f"B2 upload failed for '{key}': {e}") from e
    finally:
        _invalidate_list_cache()


def put_json(key: str, data: dict) -> None:
    body = json.dumps(data, indent=2, sort_keys=False).encode("utf-8")
    try:
        get_s3_client().put_object(
            Bucket=settings.b2_bucket_name,
            Key=key,
            Body=body,
            ContentType="application/json",
        )
    except (ClientError, BotoCoreError) as e:
        raise StorageError(f"B2 put failed for '{key}': {e}") from e
    _invalidate_list_cache()


def get_json(key: str) -> dict | None:
    """Read a small JSON object (a manifest). None when the key does not exist."""
    try:
        response = get_read_s3_client().get_object(Bucket=settings.b2_bucket_name, Key=key)
        return json.loads(response["Body"].read())
    except ClientError as e:
        if _not_found(e):
            return None
        raise StorageError(f"B2 get failed for '{key}': {e}") from e
    except BotoCoreError as e:
        raise StorageError(f"B2 get failed for '{key}': {e}") from e


def head_size(key: str) -> int | None:
    """Stored size of `key`, or None when it does not exist."""
    try:
        response = get_s3_client().head_object(Bucket=settings.b2_bucket_name, Key=key)
    except ClientError as e:
        if _not_found(e):
            return None
        raise StorageError(f"B2 head failed for '{key}': {e}") from e
    return int(response["ContentLength"])


def stream_sha256(key: str) -> tuple[str, int] | None:
    """Re-read `key` from B2 in chunks and return (sha256 hex, size).

    Uses the read-only client so a verify also proves the serving key can read
    every file. None when the object does not exist.
    """
    digest = hashlib.sha256()
    size = 0
    try:
        response = get_read_s3_client().get_object(Bucket=settings.b2_bucket_name, Key=key)
        for chunk in response["Body"].iter_chunks(_HASH_CHUNK):
            digest.update(chunk)
            size += len(chunk)
    except ClientError as e:
        if _not_found(e):
            return None
        raise StorageError(f"B2 read failed for '{key}': {e}") from e
    except BotoCoreError as e:
        raise StorageError(f"B2 read failed for '{key}': {e}") from e
    return digest.hexdigest(), size


def list_child_prefixes(prefix: str) -> list[str]:
    """Immediate "folders" under `prefix` (list_objects_v2 with Delimiter='/')."""
    client = get_read_s3_client()
    kwargs: dict = {"Bucket": settings.b2_bucket_name, "Prefix": prefix, "Delimiter": "/"}
    found: list[str] = []
    try:
        while True:
            response = client.list_objects_v2(**kwargs)
            found.extend(p["Prefix"] for p in response.get("CommonPrefixes", []))
            if not response.get("IsTruncated"):
                break
            kwargs["ContinuationToken"] = response["NextContinuationToken"]
    except (ClientError, BotoCoreError) as e:
        raise StorageError(f"B2 list failed for '{prefix}': {e}") from e
    return found


def list_objects(prefix: str) -> list[dict]:
    """Every object under `prefix` (uncached, paginated): Key, Size, LastModified."""
    client = get_read_s3_client()
    kwargs: dict = {"Bucket": settings.b2_bucket_name, "Prefix": prefix, "MaxKeys": 1000}
    contents: list[dict] = []
    try:
        while True:
            response = client.list_objects_v2(**kwargs)
            contents.extend(response.get("Contents", []))
            if not response.get("IsTruncated"):
                break
            kwargs["ContinuationToken"] = response["NextContinuationToken"]
    except (ClientError, BotoCoreError) as e:
        raise StorageError(f"B2 list failed for '{prefix}': {e}") from e
    return contents


def delete_keys(keys: list[str]) -> list[str]:
    """Delete exactly `keys` (batches of 1000). Returns the keys B2 confirmed."""
    deleted: list[str] = []
    client = get_s3_client()
    try:
        for i in range(0, len(keys), 1000):
            batch = keys[i : i + 1000]
            response = client.delete_objects(
                Bucket=settings.b2_bucket_name,
                Delete={"Objects": [{"Key": k} for k in batch], "Quiet": False},
            )
            errors = response.get("Errors", [])
            if errors:
                raise StorageError(f"B2 delete failed for {len(errors)} key(s): {errors[0]}")
            deleted.extend(d["Key"] for d in response.get("Deleted", []))
    except (ClientError, BotoCoreError) as e:
        raise StorageError(f"B2 delete failed: {e}") from e
    finally:
        _invalidate_list_cache()
    return deleted
