from pydantic import BaseModel, Field


class ErrorResponse(BaseModel):
    """Typed JSON body for every error response.

    The shape mirrors FastAPI's `HTTPException` default (`{"detail": ...}`)
    so the frontend api-client can read `.detail` uniformly for every error
    status, whether the failure was a deliberate `HTTPException` or an
    uncaught exception converted to a 500 by the catch-all middleware.
    `code` is a stable machine-readable reason (e.g. `manifest_exists`,
    `not_ready`) set by the app's own errors; it is absent on framework errors.
    """

    detail: str = "Internal server error"
    code: str | None = Field(default=None, description="Stable error code.")
