"""Publish a source model at a pinned commit into its own B2 revision prefix.

The safety rule, in order: resolve the commit -> check license and required
files -> download into a temp dir -> hash every file -> upload every file ->
head_object size check per file -> write `b2-manifest.json` LAST -> delete the
temp dir. A prefix without a manifest is "incomplete" and serving refuses it.
"""

import hashlib
import logging
import shutil
import tempfile
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

from app.config import settings
from app.repo import ATTRIBUTION_TOKEN, hf_source, model_store
from app.service.library import models_root, read_manifest
from app.types import (
    Manifest,
    ManifestFile,
    ManifestLicense,
    ManifestPublisher,
    ManifestSource,
    PublishRequest,
    SourceFile,
    SourceInspection,
)
from app.types import model_keys as mk

logger = logging.getLogger(__name__)

APP_SLUG = "vllm-object-storage-model-serving"
# Weight formats that can carry pickled code never reach the bucket.
EXCLUDED_WEIGHT_SUFFIXES = (".bin", ".pt", ".pth", ".ckpt", ".gguf", ".pkl", ".h5", ".msgpack")
CONFIG_FILES = {"config.json", "generation_config.json"}
TOKENIZER_FILES = {
    "tokenizer.json",
    "tokenizer_config.json",
    "special_tokens_map.json",
    "vocab.json",
    "merges.txt",
    "tokenizer.model",
    "added_tokens.json",
    "chat_template.jinja",
}
ATTRIBUTION_FILES = {"README.md", "NOTICE", "NOTICE.md"}

Progress = Callable[..., None]


class NotPublishableError(ValueError):
    def __init__(self, reasons: list[str]):
        self.reasons = reasons
        super().__init__("; ".join(reasons))


class ManifestExistsError(RuntimeError):
    """The revision already has a manifest and `force` was not set."""


def is_included(path: str) -> bool:
    """Top-level safetensors weights, config, tokenizer, license and card files."""
    if "/" in path or path.lower().endswith(EXCLUDED_WEIGHT_SUFFIXES):
        return False
    return (
        path.endswith(".safetensors")
        or path.endswith(".safetensors.index.json")
        or path in CONFIG_FILES
        or path in TOKENIZER_FILES
        or path in ATTRIBUTION_FILES
        or path.upper().startswith("LICENSE")
    )


def inspect_source(repo_id: str, revision: str) -> SourceInspection:
    snap = hf_source.inspect(repo_id, revision)
    files = [SourceFile(path=p, size_bytes=s, included=is_included(p)) for p, s in snap.files]
    included = [f.path for f in files if f.included]
    has_weights = any(p.endswith(".safetensors") for p in included)
    has_tokenizer = any(p in ("tokenizer.json", "tokenizer.model", "vocab.json") for p in included)
    has_config = "config.json" in included
    reasons = []
    if not mk.REVISION_RE.fullmatch(snap.commit):
        reasons.append("revision did not resolve to a 40-character commit")
    if not has_config:
        reasons.append("config.json is missing")
    if not has_weights:
        reasons.append("no *.safetensors weights (pickle formats are never published)")
    if not has_tokenizer:
        reasons.append("no tokenizer files")
    if not snap.license:
        reasons.append("the model card declares no license")
    return SourceInspection(
        repo_id=snap.repo_id,
        revision=snap.commit,
        license=snap.license,
        files=files,
        has_weights=has_weights,
        has_tokenizer=has_tokenizer,
        has_config=has_config,
        publishable=not reasons,
        reasons=reasons,
    )


def resolve_model(req: PublishRequest) -> str:
    model = req.model or mk.slugify_repo_id(req.repo_id)
    mk.validate_model_slug(model)
    return model


def check_publishable(req: PublishRequest) -> tuple[SourceInspection, str]:
    """Validate before any byte moves: raises NotPublishableError or ManifestExistsError."""
    inspection = inspect_source(req.repo_id, req.revision)
    if not inspection.publishable:
        raise NotPublishableError(inspection.reasons)
    model = resolve_model(req)
    if read_manifest(model, inspection.revision) and not req.force:
        raise ManifestExistsError(
            f"{model}@{mk.short_revision(inspection.revision)} is already published"
        )
    return inspection, model


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(8 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def staging_root() -> Path:
    root = settings.local_state_path / "staging"
    root.mkdir(parents=True, exist_ok=True)
    return root


def publish(
    inspection: SourceInspection, model: str, progress: Progress | None = None
) -> Manifest:
    """Run the publish safety sequence. Raises on any failure; no manifest then."""
    report = progress or (lambda **_: None)
    root = models_root()
    commit = inspection.revision
    prefix = mk.revision_prefix(root, model, commit)
    selected = [f for f in inspection.files if f.included]
    bytes_total = sum(f.size_bytes for f in selected)
    report(state="downloading", files_total=len(selected), bytes_total=bytes_total)

    # A forced republish drops the old manifest first, so the prefix reads as
    # incomplete (and is refused by serve) while its files are replaced.
    if read_manifest(model, commit):
        model_store.delete_keys([mk.manifest_key(root, model, commit)])

    temp = Path(tempfile.mkdtemp(prefix=f"{model}-{commit[:7]}-", dir=staging_root()))
    try:
        local = hf_source.download(
            inspection.repo_id,
            commit,
            [f.path for f in selected],
            temp,
            on_progress=lambda b, n: report(bytes_done=min(b, bytes_total), files_done=n),
        )
        entries: list[ManifestFile] = []
        for f in selected:
            path = local / f.path
            entries.append(
                ManifestFile(path=f.path, size_bytes=path.stat().st_size, sha256=_sha256(path))
            )

        done = {"bytes": 0}

        def on_bytes(n: int) -> None:
            done["bytes"] += n
            report(bytes_done=done["bytes"])

        report(
            state="uploading",
            files_done=0,
            bytes_done=0,
            bytes_total=sum(e.size_bytes for e in entries),
        )
        for i, entry in enumerate(entries, start=1):
            model_store.upload_file(local / entry.path, mk.file_key(root, model, commit, entry.path), on_bytes)
            report(files_done=i)

        report(state="verifying")
        for entry in entries:
            stored = model_store.head_size(mk.file_key(root, model, commit, entry.path))
            if stored != entry.size_bytes:
                raise RuntimeError(
                    f"size check failed for {entry.path}: local {entry.size_bytes}, B2 {stored}"
                )

        license_files = [e.path for e in entries if e.path.upper().startswith("LICENSE")]
        manifest = Manifest(
            model=model,
            source=ManifestSource(repo_id=inspection.repo_id, revision=commit),
            license=ManifestLicense(
                id=inspection.license, files=license_files or (["README.md"] if any(e.path == "README.md" for e in entries) else [])
            ),
            prefix=prefix,
            files=entries,
            total_bytes=sum(e.size_bytes for e in entries),
            published_at=datetime.now(UTC),
            publisher=ManifestPublisher(app=APP_SLUG, user_agent=ATTRIBUTION_TOKEN),
        )
        # LAST: the manifest is what makes the prefix servable.
        model_store.put_json(mk.manifest_key(root, model, commit), manifest.model_dump(mode="json"))
        logger.info("Published %s@%s (%d files)", model, commit[:7], len(entries))
        return manifest
    finally:
        shutil.rmtree(temp, ignore_errors=True)
