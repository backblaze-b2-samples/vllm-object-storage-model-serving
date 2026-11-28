"""httpx client for the vLLM OpenAI-compatible server."""

import httpx

from app.config import settings


class VllmClientError(RuntimeError):
    """vLLM answered with an error or could not be reached."""


def base_url() -> str:
    return f"http://127.0.0.1:{settings.vllm_port}"


def is_healthy(timeout: float = 3.0) -> bool:
    try:
        return httpx.get(f"{base_url()}/health", timeout=timeout).status_code == 200
    except httpx.HTTPError:
        return False


def list_models(timeout: float = 5.0) -> list[dict]:
    try:
        response = httpx.get(f"{base_url()}/v1/models", timeout=timeout)
        response.raise_for_status()
    except httpx.HTTPError as e:
        raise VllmClientError(f"/v1/models failed: {e}") from e
    return list(response.json().get("data", []))


def server_version(timeout: float = 3.0) -> str | None:
    try:
        response = httpx.get(f"{base_url()}/version", timeout=timeout)
        return response.json().get("version") if response.status_code == 200 else None
    except (httpx.HTTPError, ValueError):
        return None


def chat_completion(
    model: str, prompt: str, max_tokens: int, temperature: float, timeout: float = 300.0
) -> dict:
    payload = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "max_tokens": max_tokens,
        "temperature": temperature,
    }
    try:
        response = httpx.post(f"{base_url()}/v1/chat/completions", json=payload, timeout=timeout)
        response.raise_for_status()
    except httpx.HTTPStatusError as e:
        raise VllmClientError(
            f"chat completion failed ({e.response.status_code}): {e.response.text[:300]}"
        ) from e
    except httpx.HTTPError as e:
        raise VllmClientError(f"chat completion failed: {e}") from e
    return response.json()
