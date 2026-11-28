"""Models for published model revisions, their manifests, publish jobs and the Library."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.types.base import ResponseModel

FileKind = Literal["weights", "config", "tokenizer", "manifest", "license", "other"]
PublishState = Literal["queued", "downloading", "uploading", "verifying", "succeeded", "failed"]


class ManifestFile(ResponseModel):
    path: str
    size_bytes: int
    sha256: str


class ManifestSource(ResponseModel):
    type: Literal["huggingface"] = "huggingface"
    repo_id: str
    revision: str = Field(description="The full 40-hex source commit.")


class ManifestLicense(ResponseModel):
    id: str | None = Field(default=None, description="SPDX-style id from the model card.")
    files: list[str] = Field(default_factory=list)


class ManifestPublisher(ResponseModel):
    app: str
    user_agent: str


class Manifest(ResponseModel):
    """``b2-manifest.json``, written LAST into a revision prefix."""

    schema_version: int = 1
    model: str
    source: ManifestSource
    license: ManifestLicense
    prefix: str
    files: list[ManifestFile]
    total_bytes: int
    published_at: datetime
    publisher: ManifestPublisher


class ModelSummary(ResponseModel):
    model: str
    repo_id: str | None
    revision_count: int
    total_bytes: int


class SourceInspectRequest(BaseModel):
    repo_id: str = Field(min_length=3, max_length=200, examples=["HuggingFaceTB/SmolLM2-135M-Instruct"])
    revision: str = Field(min_length=1, max_length=200, description="A commit (preferred) or a branch.")


class SourceFile(ResponseModel):
    path: str
    size_bytes: int
    included: bool


class SourceInspection(ResponseModel):
    repo_id: str
    revision: str = Field(description="The resolved 40-hex commit.")
    license: str | None
    files: list[SourceFile]
    has_weights: bool
    has_tokenizer: bool
    has_config: bool
    publishable: bool
    reasons: list[str]


class RevisionSummary(ResponseModel):
    model: str
    revision: str
    repo_id: str | None
    prefix: str
    s3_uri: str
    file_count: int
    total_bytes: int
    license: str | None
    published_at: datetime | None
    complete: bool = Field(description="True only when b2-manifest.json exists in the prefix.")
    is_serving: bool


class RevisionFile(ResponseModel):
    path: str
    size_bytes: int
    sha256: str | None


class RevisionDetail(RevisionSummary):
    manifest: Manifest | None
    files: list[RevisionFile]


class PublishRequest(BaseModel):
    repo_id: str = Field(min_length=3, max_length=200)
    revision: str = Field(min_length=1, max_length=200)
    model: str | None = Field(default=None, description="Defaults to a slug of the repo id.")
    force: bool = Field(default=False, description="Replace an existing manifest.")


class PublishJob(ResponseModel):
    job_id: str
    model: str
    revision: str
    state: PublishState
    files_done: int
    files_total: int
    bytes_done: int
    bytes_total: int
    error: str | None = None
    started_at: datetime
    finished_at: datetime | None = None


class VerifyFile(ResponseModel):
    path: str
    expected_sha256: str
    actual_sha256: str | None
    size_expected: int
    size_actual: int | None
    match: bool


class VerifyResult(ResponseModel):
    match: bool
    files: list[VerifyFile]


class DeleteRevisionResult(ResponseModel):
    deleted_keys: list[str]


class LibraryEntry(ResponseModel):
    key: str
    model: str
    revision: str
    path: str
    kind: FileKind
    size_bytes: int
    last_modified: datetime
