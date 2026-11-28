"""Routes for models, source inspection and the model-revision lifecycle.

Handlers are sync `def` (blocking boto3 / Hub calls run in Starlette's
threadpool, see runtime/files.py). They only translate service errors to HTTP.
"""

from fastapi import APIRouter, Query

from app.repo.hf_source import SourceError
from app.repo.model_store import StorageError
from app.runtime.errors import ApiError, error_responses
from app.service import library, publish_jobs, revisions
from app.service.publish import ManifestExistsError, NotPublishableError, inspect_source
from app.service.serving import manager
from app.types import (
    DeleteRevisionResult,
    ModelSummary,
    PublishJob,
    PublishRequest,
    RevisionDetail,
    RevisionSummary,
    SourceInspection,
    SourceInspectRequest,
    VerifyResult,
)
from app.types.model_keys import InvalidModelKeyError

router = APIRouter()


def _storage_error(e: StorageError) -> ApiError:
    return ApiError(502, "storage_error", str(e))


@router.get("/models", response_model=list[ModelSummary], responses=error_responses(502))
def list_models_endpoint():
    try:
        return library.list_models()
    except StorageError as e:
        raise _storage_error(e) from None


@router.post(
    "/sources/inspect", response_model=SourceInspection, responses=error_responses(404, 422)
)
def inspect_source_endpoint(body: SourceInspectRequest):
    try:
        return inspect_source(body.repo_id, body.revision)
    except SourceError as e:
        raise ApiError(404, "source_not_found", str(e)) from None


@router.get("/revisions", response_model=list[RevisionSummary], responses=error_responses(422, 502))
def list_revisions_endpoint(model: str | None = None):
    try:
        return library.list_revisions(model, served=manager().served())
    except InvalidModelKeyError as e:
        raise ApiError(422, "invalid_key", str(e)) from None
    except StorageError as e:
        raise _storage_error(e) from None


@router.post(
    "/revisions",
    response_model=PublishJob,
    status_code=202,
    responses=error_responses(404, 409, 422, 502),
)
def publish_revision_endpoint(body: PublishRequest):
    try:
        return publish_jobs.submit(body)
    except NotPublishableError as e:
        raise ApiError(422, "not_publishable", str(e)) from None
    except ManifestExistsError as e:
        raise ApiError(409, "manifest_exists", str(e)) from None
    except InvalidModelKeyError as e:
        raise ApiError(422, "invalid_key", str(e)) from None
    except SourceError as e:
        raise ApiError(404, "source_not_found", str(e)) from None
    except StorageError as e:
        raise _storage_error(e) from None


@router.get("/publish-jobs", response_model=list[PublishJob])
def list_publish_jobs_endpoint():
    """Recent publish jobs of this API process, newest first, so any page can
    pick a running publish back up after its dialog closed or the tab reloaded."""
    return publish_jobs.list_jobs()


@router.get("/publish-jobs/{job_id}", response_model=PublishJob, responses=error_responses(404))
def publish_job_endpoint(job_id: str):
    try:
        return publish_jobs.get(job_id)
    except publish_jobs.JobNotFoundError:
        raise ApiError(404, "job_not_found", f"publish job {job_id} not found") from None


@router.get(
    "/revisions/{model}/{revision}",
    response_model=RevisionDetail,
    responses=error_responses(404, 422, 502),
)
def revision_detail_endpoint(model: str, revision: str):
    try:
        return library.get_revision(model, revision, served=manager().served())
    except InvalidModelKeyError as e:
        raise ApiError(422, "invalid_key", str(e)) from None
    except library.RevisionNotFoundError as e:
        raise ApiError(404, "revision_not_found", str(e)) from None
    except StorageError as e:
        raise _storage_error(e) from None


@router.post(
    "/revisions/{model}/{revision}/verify",
    response_model=VerifyResult,
    responses=error_responses(404, 422, 502),
)
def verify_revision_endpoint(model: str, revision: str):
    try:
        return revisions.verify_revision(model, revision)
    except InvalidModelKeyError as e:
        raise ApiError(422, "invalid_key", str(e)) from None
    except revisions.ManifestMissingError as e:
        raise ApiError(404, "manifest_missing", str(e)) from None
    except StorageError as e:
        raise _storage_error(e) from None


@router.delete(
    "/revisions/{model}/{revision}",
    response_model=DeleteRevisionResult,
    responses=error_responses(404, 409, 422, 502),
)
def delete_revision_endpoint(
    model: str,
    revision: str,
    confirm: str = Query(description="Must equal the first 7 characters of the revision."),
):
    try:
        return revisions.delete_revision(model, revision, confirm, served=manager().served())
    except InvalidModelKeyError as e:
        raise ApiError(422, "invalid_key", str(e)) from None
    except revisions.DeleteRefusedError as e:
        raise ApiError(409, "delete_refused", str(e)) from None
    except revisions.DeleteNotFoundError as e:
        raise ApiError(404, "revision_not_found", str(e)) from None
    except StorageError as e:
        raise _storage_error(e) from None
