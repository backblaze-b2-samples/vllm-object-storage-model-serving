"""Hugging Face Hub adapter: inspect and download a model at a pinned commit.

Only public metadata and files are read. `HF_TOKEN` is passed only when set,
for gated or private sources.
"""

from dataclasses import dataclass
from pathlib import Path

from huggingface_hub import HfApi, snapshot_download
from huggingface_hub.utils import HfHubHTTPError, RepositoryNotFoundError, RevisionNotFoundError

from app.config import settings


class SourceError(RuntimeError):
    """The source repo or revision could not be resolved or downloaded."""


@dataclass(frozen=True)
class SourceSnapshot:
    repo_id: str
    commit: str
    license: str | None
    files: list[tuple[str, int]]  # (path, size_bytes)


def _token() -> str | None:
    return settings.hf_token or None


def inspect(repo_id: str, revision: str) -> SourceSnapshot:
    """Resolve `revision` to a commit and list the repo's files with sizes."""
    try:
        info = HfApi().model_info(
            repo_id, revision=revision, files_metadata=True, token=_token()
        )
    except (RepositoryNotFoundError, RevisionNotFoundError) as e:
        raise SourceError(f"{repo_id}@{revision} not found on the Hugging Face Hub") from e
    except HfHubHTTPError as e:
        raise SourceError(f"Hugging Face Hub error for {repo_id}@{revision}: {e}") from e
    card = info.card_data.to_dict() if info.card_data else {}
    license_id = card.get("license")
    if isinstance(license_id, list):
        license_id = license_id[0] if license_id else None
    files = [(s.rfilename, int(s.size or 0)) for s in (info.siblings or [])]
    return SourceSnapshot(
        repo_id=repo_id, commit=info.sha or revision, license=license_id, files=files
    )


def download(repo_id: str, commit: str, paths: list[str], dest: Path) -> Path:
    """Download exactly `paths` at `commit` into `dest` (no shared HF cache)."""
    try:
        local = snapshot_download(
            repo_id=repo_id,
            revision=commit,
            allow_patterns=paths,
            local_dir=str(dest),
            token=_token(),
        )
    except HfHubHTTPError as e:
        raise SourceError(f"Download failed for {repo_id}@{commit}: {e}") from e
    return Path(local)
