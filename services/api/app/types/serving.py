"""Models for the vLLM serving session, prompts and the read-only server config."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.types.base import ResponseModel

ServingState = Literal["stopped", "starting", "ready", "failed"]


class ServeRequest(BaseModel):
    model: str
    revision: str


class ServingStatus(ResponseModel):
    state: ServingState
    runtime: str
    model: str | None = None
    revision: str | None = None
    source_revision: str | None = Field(
        default=None, description="Source commit recorded in the served revision's manifest."
    )
    s3_uri: str | None = Field(default=None, description="The s3:// prefix vLLM was started with.")
    loaded_root: str | None = Field(
        default=None, description="The `root` vLLM reports in /v1/models for the served model."
    )
    served_model_name: str | None = None
    session_id: str | None = None
    started_at: datetime | None = None
    ready_at: datetime | None = None
    error: str | None = None
    vllm_version: str | None = None
    streamer_version: str | None = None
    image: str | None = None


class ServingLogs(ResponseModel):
    session_id: str | None
    lines: list[str]


class PromptRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=4000)
    max_tokens: Literal[16, 32, 64, 128] = 64
    temperature: Literal[0.0, 0.7] = 0.0


class PromptResult(ResponseModel):
    served_model_name: str
    loaded_root: str
    model: str
    revision: str
    source_revision: str | None
    text: str
    finish_reason: str | None
    prompt_tokens: int
    completion_tokens: int
    latency_ms: int


class ServerConfig(ResponseModel):
    models_root: str
    serving_runtime: str
    vllm_image: str
    vllm_port: int
    vllm_version: str
    streamer_version: str
    read_key_configured: bool
    attribution_token: str
