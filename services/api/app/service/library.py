"""Read side of the model store: models, revisions, manifests and Library entries.

Everything is derived from B2 itself: a revision is a `<model>/<revision>/`
prefix, and it is *complete* only when its `b2-manifest.json` exists (the
manifest is written last by publish). There is no database.
"""

from collections import defaultdict

from app.config import settings
from app.repo import model_store
from app.types import (
    LibraryEntry,
    Manifest,
    ModelSummary,
    RevisionDetail,
    RevisionFile,
    RevisionSummary,
)
from app.types import model_keys as mk

Served = tuple[str, str] | None  # (model, revision) currently starting or ready


class RevisionNotFoundError(LookupError):
    """No object exists under the requested revision prefix."""


def models_root() -> str:
    return mk.normalize_models_root(settings.models_root)


def read_manifest(model: str, revision: str) -> Manifest | None:
    data = model_store.get_json(mk.manifest_key(models_root(), model, revision))
    return Manifest.model_validate(data) if data else None


def _model_slugs() -> list[str]:
    root = models_root()
    slugs = []
    for prefix in model_store.list_child_prefixes(root):
        slug = prefix[len(root) :].rstrip("/")
        if mk.MODEL_SLUG_RE.fullmatch(slug):
            slugs.append(slug)
    return sorted(slugs)


def _group_by_revision(model: str) -> dict[str, list[dict]]:
    """Objects under one model prefix, grouped by valid 40-hex revision."""
    prefix = mk.model_prefix(models_root(), model)
    groups: dict[str, list[dict]] = defaultdict(list)
    for obj in model_store.list_objects(prefix):
        rest = obj["Key"][len(prefix) :]
        revision, _, path = rest.partition("/")
        if path and mk.REVISION_RE.fullmatch(revision):
            groups[revision].append({**obj, "path": path})
    return groups


def _summary(model: str, revision: str, objects: list[dict], served: Served) -> RevisionSummary:
    has_manifest = any(o["path"] == mk.MANIFEST_NAME for o in objects)
    manifest = read_manifest(model, revision) if has_manifest else None
    prefix = mk.revision_prefix(models_root(), model, revision)
    data_files = [o for o in objects if o["path"] != mk.MANIFEST_NAME]
    return RevisionSummary(
        model=model,
        revision=revision,
        repo_id=manifest.source.repo_id if manifest else None,
        prefix=prefix,
        s3_uri=mk.s3_uri(settings.b2_bucket_name, prefix),
        file_count=len(data_files),
        total_bytes=sum(int(o["Size"]) for o in data_files),
        license=manifest.license.id if manifest else None,
        published_at=manifest.published_at if manifest else None,
        complete=manifest is not None,
        is_serving=served == (model, revision),
    )


def list_revisions(model: str | None = None, served: Served = None) -> list[RevisionSummary]:
    slugs = [model] if model else _model_slugs()
    out: list[RevisionSummary] = []
    for slug in slugs:
        mk.validate_model_slug(slug)
        for revision, objects in _group_by_revision(slug).items():
            out.append(_summary(slug, revision, objects, served))
    # Newest published first; incomplete prefixes (no manifest) last.
    return sorted(
        out, key=lambda r: r.published_at.timestamp() if r.published_at else 0, reverse=True
    )


def list_models() -> list[ModelSummary]:
    by_model: dict[str, list[RevisionSummary]] = defaultdict(list)
    for rev in list_revisions():
        by_model[rev.model].append(rev)
    return [
        ModelSummary(
            model=model,
            repo_id=next((r.repo_id for r in revs if r.repo_id), None),
            revision_count=len(revs),
            total_bytes=sum(r.total_bytes for r in revs),
        )
        for model, revs in sorted(by_model.items())
    ]


def get_revision(model: str, revision: str, served: Served = None) -> RevisionDetail:
    mk.validate_model_slug(model)
    mk.validate_revision(revision)
    objects = _group_by_revision(model).get(revision)
    if not objects:
        raise RevisionNotFoundError(f"{model}@{mk.short_revision(revision)} not found")
    summary = _summary(model, revision, objects, served)
    manifest = read_manifest(model, revision) if summary.complete else None
    hashes = {f.path: f.sha256 for f in manifest.files} if manifest else {}
    files = [
        RevisionFile(path=o["path"], size_bytes=int(o["Size"]), sha256=hashes.get(o["path"]))
        for o in sorted(objects, key=lambda o: o["path"])
    ]
    return RevisionDetail(**summary.model_dump(), manifest=manifest, files=files)


def library_entries(model: str | None = None, revision: str | None = None) -> list[LibraryEntry]:
    """Every object under MODELS_ROOT, grouped by model -> revision -> file."""
    entries: list[LibraryEntry] = []
    for slug in [model] if model else _model_slugs():
        mk.validate_model_slug(slug)
        for rev, objects in sorted(_group_by_revision(slug).items()):
            if revision and rev != revision:
                continue
            for o in sorted(objects, key=lambda o: o["path"]):
                entries.append(
                    LibraryEntry(
                        key=o["Key"],
                        model=slug,
                        revision=rev,
                        path=o["path"],
                        kind=mk.classify_file(o["path"]),
                        size_bytes=int(o["Size"]),
                        last_modified=o["LastModified"],
                    )
                )
    return entries
