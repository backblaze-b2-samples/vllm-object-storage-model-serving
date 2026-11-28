"""The B2 -> loader environment mapping, the `vllm serve` argv, and log redaction.

Run:ai Model Streamer reads S3 settings from the standard AWS variables, so the
standard `B2_*` names are mapped onto them here and nowhere else.
"""

import re

from app.config import settings
from app.repo import ATTRIBUTION_TOKEN

STREAMER_RETRY_WINDOW_SECONDS = 120
SECRET_ENV_NAMES = ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY")
_REDACTED = "[redacted]"
# Generic shapes worth masking even if a value is not in the env mapping:
# B2 key ids/application keys and AWS-style signatures in URLs.
_SECRET_PATTERNS = [
    re.compile(r"(?i)(X-Amz-Signature|X-Amz-Credential|Signature|Credential)=[^&\s\"']+"),
    re.compile(r"(?i)(aws_secret_access_key|aws_access_key_id)['\"]?\s*[:=]\s*['\"]?[^\s'\",]+"),
]


def serving_credentials() -> tuple[str, str, bool]:
    """(key_id, key, uses_upload_key). Prefers the read-only serving key."""
    if settings.read_key_configured:
        return settings.b2_read_application_key_id, settings.b2_read_application_key, False
    return settings.b2_application_key_id, settings.b2_application_key, True


def loader_env(key_id: str | None = None, key: str | None = None) -> dict[str, str]:
    """Environment for the vLLM process. Explicit key args override (negative tests)."""
    default_id, default_key, _ = serving_credentials()
    return {
        "AWS_ACCESS_KEY_ID": key_id if key_id is not None else default_id,
        "AWS_SECRET_ACCESS_KEY": key if key is not None else default_key,
        "AWS_ENDPOINT_URL": settings.endpoint_url,
        "AWS_REGION": settings.b2_region,
        "AWS_DEFAULT_REGION": settings.b2_region,
        "AWS_EC2_METADATA_DISABLED": "true",
        "RUNAI_STREAMER_S3_USE_VIRTUAL_ADDRESSING": "0",
        # Per-chunk application retry window (seconds). The streamer default 0
        # disables it, so one transient transport/5xx/429 error on a ranged
        # read aborted the whole load in the trial ("File access error").
        "RUNAI_STREAMER_S3_TIMEOUT": str(STREAMER_RETRY_WINDOW_SECONDS),
        "AWS_SDK_UA_APP_ID": ATTRIBUTION_TOKEN,
        "HF_HUB_OFFLINE": "1",
        "TRANSFORMERS_OFFLINE": "1",
    }


def vllm_args(s3_uri: str, served_model_name: str) -> list[str]:
    """`vllm serve` argv. Contains no credential, by construction."""
    return [
        "vllm",
        "serve",
        s3_uri,
        "--load-format",
        "runai_streamer",
        "--served-model-name",
        served_model_name,
        "--max-model-len",
        str(settings.vllm_max_model_len),
        "--dtype",
        settings.vllm_dtype,
        "--kv-cache-memory-bytes",
        str(kv_cache_bytes()),
    ]


def kv_cache_bytes() -> int:
    return int(settings.vllm_cpu_kvcache_space * 1024**3)


def redact(line: str, secrets: list[str]) -> str:
    for value in secrets:
        if value and len(value) >= 6:
            line = line.replace(value, _REDACTED)
    for pattern in _SECRET_PATTERNS:
        line = pattern.sub(lambda m: f"{m.group(1)}={_REDACTED}", line)
    return line


def secret_values(env: dict[str, str]) -> list[str]:
    values = [env.get(name, "") for name in SECRET_ENV_NAMES]
    values += [settings.b2_application_key, settings.b2_application_key_id]
    values += [settings.b2_read_application_key, settings.b2_read_application_key_id]
    return [v for v in values if v]
