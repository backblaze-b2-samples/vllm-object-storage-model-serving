"""Revision lifecycle actions beyond publish: checksum verify and prefix-scoped delete."""

import logging

from app.repo import model_store
from app.service.library import Served, models_root, read_manifest
from app.types import DeleteRevisionResult, VerifyFile, VerifyResult
from app.types import model_keys as mk

logger = logging.getLogger(__name__)


class ManifestMissingError(LookupError):
    """Verify needs a manifest; the revision is incomplete or absent."""


class DeleteRefusedError(RuntimeError):
    """Deletion is refused: wrong confirmation or the revision is being served."""


class DeleteNotFoundError(LookupError):
    """Nothing exists under the revision prefix."""


def verify_revision(model: str, revision: str) -> VerifyResult:
    """Re-read every manifest file from B2 and compare sha256 and size."""
    manifest = read_manifest(model, revision)
    if manifest is None:
        raise ManifestMissingError(f"{model}@{mk.short_revision(revision)} has no manifest")
    root = models_root()
    files: list[VerifyFile] = []
    for entry in manifest.files:
        result = model_store.stream_sha256(mk.file_key(root, model, revision, entry.path))
        actual, size = result if result else (None, None)
        files.append(
            VerifyFile(
                path=entry.path,
                expected_sha256=entry.sha256,
                actual_sha256=actual,
                size_expected=entry.size_bytes,
                size_actual=size,
                match=actual == entry.sha256 and size == entry.size_bytes,
            )
        )
    return VerifyResult(match=bool(files) and all(f.match for f in files), files=files)


def delete_revision(model: str, revision: str, confirm: str, served: Served) -> DeleteRevisionResult:
    """Delete exactly the keys under one revision prefix.

    `confirm` must equal the 7-character short revision. Refused while the
    revision is starting or served.
    """
    mk.validate_model_slug(model)
    mk.validate_revision(revision)
    if confirm != mk.short_revision(revision):
        raise DeleteRefusedError("confirmation must equal the 7-character short revision")
    if served == (model, revision):
        raise DeleteRefusedError("revision is being served; stop or switch first")
    prefix = mk.revision_prefix(models_root(), model, revision)
    keys = [o["Key"] for o in model_store.list_objects(prefix) if o["Key"].startswith(prefix)]
    if not keys:
        raise DeleteNotFoundError(f"nothing stored under {prefix}")
    # Manifest first: the prefix turns "incomplete" before any weight disappears.
    manifest = mk.manifest_key(models_root(), model, revision)
    ordered = [k for k in keys if k == manifest] + [k for k in keys if k != manifest]
    deleted = model_store.delete_keys(ordered[:1]) + model_store.delete_keys(ordered[1:])
    logger.info("Deleted revision %s@%s (%d keys)", model, revision[:7], len(deleted))
    return DeleteRevisionResult(deleted_keys=deleted)
