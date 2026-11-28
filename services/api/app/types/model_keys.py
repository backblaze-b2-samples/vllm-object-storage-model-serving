"""Pure validation and key-building rules for the B2 model layout.

Layout: ``<MODELS_ROOT><model>/<revision>/<file>`` where ``<model>`` is a slug of
the source repo id and ``<revision>`` is the full 40-hex source commit. Every
key the app writes or deletes is built here, so nothing can escape its prefix.
"""

import re

MODEL_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9.-]{1,62}$")
REVISION_RE = re.compile(r"^[0-9a-f]{40}$")
# A relative file path inside a revision prefix: no traversal, no leading slash.
_SAFE_PATH_RE = re.compile(r"^(?!/)(?!.*(?:^|/)\.\.(?:/|$))[A-Za-z0-9._/-]{1,512}$")

MANIFEST_NAME = "b2-manifest.json"
SHORT_REVISION_LENGTH = 7


class InvalidModelKeyError(ValueError):
    """Raised when a model slug, revision or file path fails validation."""


def slugify_repo_id(repo_id: str) -> str:
    """``HuggingFaceTB/SmolLM2-135M-Instruct`` -> ``smollm2-135m-instruct``."""
    name = repo_id.rsplit("/", 1)[-1].lower()
    slug = re.sub(r"[^a-z0-9.-]+", "-", name).strip("-.")
    validate_model_slug(slug)
    return slug


def validate_model_slug(model: str) -> None:
    if not MODEL_SLUG_RE.fullmatch(model or ""):
        raise InvalidModelKeyError(
            f"Invalid model slug {model!r}: use 2-63 chars of a-z, 0-9, '.' or '-'"
        )


def validate_revision(revision: str) -> None:
    if not REVISION_RE.fullmatch(revision or ""):
        raise InvalidModelKeyError(
            f"Invalid revision {revision!r}: must be a full 40-character commit hash"
        )


def validate_file_path(path: str) -> None:
    if not _SAFE_PATH_RE.fullmatch(path or ""):
        raise InvalidModelKeyError(f"Invalid file path {path!r} inside a revision")


def normalize_models_root(models_root: str) -> str:
    root = (models_root or "").strip().lstrip("/")
    if root and not root.endswith("/"):
        root += "/"
    if ".." in root.split("/"):
        raise InvalidModelKeyError("MODELS_ROOT must not contain '..'")
    return root


def model_prefix(models_root: str, model: str) -> str:
    validate_model_slug(model)
    return f"{normalize_models_root(models_root)}{model}/"


def revision_prefix(models_root: str, model: str, revision: str) -> str:
    validate_revision(revision)
    return f"{model_prefix(models_root, model)}{revision}/"


def file_key(models_root: str, model: str, revision: str, path: str) -> str:
    validate_file_path(path)
    return f"{revision_prefix(models_root, model, revision)}{path}"


def manifest_key(models_root: str, model: str, revision: str) -> str:
    return f"{revision_prefix(models_root, model, revision)}{MANIFEST_NAME}"


def s3_uri(bucket: str, prefix: str) -> str:
    return f"s3://{bucket}/{prefix}"


def short_revision(revision: str) -> str:
    return revision[:SHORT_REVISION_LENGTH]


def classify_file(path: str) -> str:
    """Library ``kind`` for a file inside a revision prefix."""
    name = path.rsplit("/", 1)[-1].lower()
    if name == MANIFEST_NAME:
        return "manifest"
    if name.endswith(".safetensors") or name.endswith(".safetensors.index.json"):
        return "weights"
    if name.startswith("license") or name in ("readme.md", "notice", "notice.md"):
        return "license"
    if name.startswith("tokenizer") or name in (
        "special_tokens_map.json",
        "vocab.json",
        "merges.txt",
        "chat_template.jinja",
        "added_tokens.json",
    ):
        return "tokenizer"
    if name in ("config.json", "generation_config.json"):
        return "config"
    return "other"
