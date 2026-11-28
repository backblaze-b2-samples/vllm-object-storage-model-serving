"""Send a prompt through vLLM's OpenAI-compatible API and report which revision answered."""

import time

from app.repo import vllm_client
from app.service.serving import ServingConflictError, manager
from app.types import PromptRequest, PromptResult


def send_prompt(req: PromptRequest) -> PromptResult:
    status = manager().status()
    if status.state != "ready" or not status.served_model_name:
        raise ServingConflictError(f"vLLM is not ready (state: {status.state})")
    started = time.monotonic()
    body = vllm_client.chat_completion(
        status.served_model_name, req.prompt, req.max_tokens, req.temperature
    )
    choice = (body.get("choices") or [{}])[0]
    usage = body.get("usage") or {}
    result = PromptResult(
        served_model_name=status.served_model_name,
        loaded_root=status.loaded_root or "",
        model=status.model or "",
        revision=status.revision or "",
        source_revision=status.source_revision,
        text=(choice.get("message") or {}).get("content") or "",
        finish_reason=choice.get("finish_reason"),
        prompt_tokens=int(usage.get("prompt_tokens") or 0),
        completion_tokens=int(usage.get("completion_tokens") or 0),
        latency_ms=int((time.monotonic() - started) * 1000),
    )
    return result
