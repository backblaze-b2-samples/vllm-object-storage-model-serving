"""Loader logs never carry credentials: values from the env mapping and signed-URL parts."""

import pytest

from app.config import settings
from app.service import serving_env


@pytest.fixture
def creds(monkeypatch):
    monkeypatch.setattr(settings, "b2_application_key_id", "upload-key-id-123456")
    monkeypatch.setattr(settings, "b2_application_key", "upload-secret-abcdef")


def test_env_values_are_redacted(creds):
    env = serving_env.loader_env()
    secrets = serving_env.secret_values(env)
    line = "connecting with upload-key-id-123456 / upload-secret-abcdef"
    out = serving_env.redact(line, secrets)
    assert "upload-key-id-123456" not in out and "upload-secret-abcdef" not in out


def test_signature_and_credential_parameters_are_redacted():
    line = "GET /b/k?X-Amz-Credential=abc%2F2026&X-Amz-Signature=deadbeef HTTP/1.1"
    out = serving_env.redact(line, [])
    assert "deadbeef" not in out and "abc%2F2026" not in out


def test_aws_assignments_are_redacted():
    out = serving_env.redact("aws_secret_access_key='s3cr3tvalue'", [])
    assert "s3cr3tvalue" not in out


def test_session_logs_are_redacted(fake_serving, creds):
    fake_serving.runtime.info = type("I", (), {"running": True, "labels": {}, "exit_code": None})()
    fake_serving.runtime.log_lines = ["key upload-secret-abcdef leaked?", "Loading safetensors"]
    _session, lines = fake_serving.logs(10)
    assert lines[0] == "key [redacted] leaked?"
    assert lines[1] == "Loading safetensors"
