"""Routes for the vLLM serving session, its logs and the prompt playground."""

from fastapi import APIRouter, Query

from app.repo.model_store import StorageError
from app.repo.vllm_client import VllmClientError
from app.runtime.errors import ApiError, error_responses
from app.service import prompt
from app.service.serving import IncompleteRevisionError, ServingConflictError, manager
from app.types import PromptRequest, PromptResult, ServeRequest, ServingLogs, ServingStatus
from app.types.model_keys import InvalidModelKeyError

router = APIRouter()


@router.get("/serving", response_model=ServingStatus)
def serving_status_endpoint():
    return manager().status()


@router.post(
    "/serving",
    response_model=ServingStatus,
    status_code=202,
    responses=error_responses(409, 422, 502),
)
def serve_endpoint(body: ServeRequest):
    """Start vLLM on a revision, or switch to it (stop, then restart)."""
    try:
        return manager().start(body.model, body.revision)
    except InvalidModelKeyError as e:
        raise ApiError(422, "invalid_key", str(e)) from None
    except IncompleteRevisionError as e:
        raise ApiError(409, "incomplete_revision", str(e)) from None
    except StorageError as e:
        raise ApiError(502, "storage_error", str(e)) from None


@router.delete("/serving", response_model=ServingStatus)
def stop_serving_endpoint():
    return manager().stop()


@router.get("/serving/logs", response_model=ServingLogs)
def serving_logs_endpoint(tail: int = Query(default=200, ge=1, le=5000)):
    session_id, lines = manager().logs(tail)
    return ServingLogs(session_id=session_id, lines=lines)


@router.post(
    "/serving/completions",
    response_model=PromptResult,
    responses=error_responses(409, 502),
)
def completion_endpoint(body: PromptRequest):
    try:
        return prompt.send_prompt(body)
    except ServingConflictError as e:
        raise ApiError(409, "not_ready", str(e)) from None
    except VllmClientError as e:
        raise ApiError(502, "vllm_error", str(e)) from None
