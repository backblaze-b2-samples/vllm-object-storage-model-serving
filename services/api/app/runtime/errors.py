"""HTTP error helper: every app error carries a stable `code` next to `detail`."""

from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse

from app.types import ErrorResponse


class ApiError(HTTPException):
    def __init__(self, status_code: int, code: str, detail: str):
        super().__init__(status_code=status_code, detail=detail)
        self.code = code


async def api_error_handler(_request: Request, exc: ApiError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content=ErrorResponse(detail=str(exc.detail), code=exc.code).model_dump(),
    )


def error_responses(*codes: int) -> dict:
    """OpenAPI `responses=` entries documenting the ErrorResponse body."""
    return {code: {"model": ErrorResponse} for code in codes}
