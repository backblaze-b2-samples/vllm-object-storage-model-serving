from pydantic import Field

from app.types.base import ResponseModel


class HealthStatus(ResponseModel):
    """Liveness plus B2 reachability and the serving runtime's state.

    The route answers HTTP 200 even when B2 is unreachable, so a caller must
    read `b2_connected` rather than trusting the status code.
    """

    status: str = Field(description='"healthy" when B2 answered, else "degraded".')
    b2_connected: bool = Field(
        description="True when the bucket answered a cheap head request."
    )
    serving_state: str = Field(
        description="stopped | starting | ready | failed: the vLLM serving session."
    )
    docker_available: bool = Field(
        description="True when the Docker CLI answered (needed by SERVING_RUNTIME=docker)."
    )
