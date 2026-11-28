"""Library route (asset explorer scoped to MODELS_ROOT) and the read-only server config."""

from fastapi import APIRouter

from app.repo.model_store import StorageError
from app.runtime.errors import ApiError, error_responses
from app.service import library
from app.service.serving import server_config
from app.types import LibraryEntry, ServerConfig
from app.types.model_keys import InvalidModelKeyError

router = APIRouter()


@router.get("/library", response_model=list[LibraryEntry], responses=error_responses(422, 502))
def library_endpoint(model: str | None = None, revision: str | None = None):
    try:
        return library.library_entries(model, revision)
    except InvalidModelKeyError as e:
        raise ApiError(422, "invalid_key", str(e)) from None
    except StorageError as e:
        raise ApiError(502, "storage_error", str(e)) from None


@router.get("/settings/server", response_model=ServerConfig)
def server_settings_endpoint():
    return server_config()
