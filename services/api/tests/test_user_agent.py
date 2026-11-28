"""Every app-created S3 client carries the B2 attribution token; the loader gets it too."""

from app.config import settings
from app.repo import b2_client
from app.service import serving_env

TOKEN = "b2ai-vllm-model-serving"


def _capture(monkeypatch):
    captured = []

    def fake_client(*_args, **kwargs):
        captured.append(kwargs)
        return object()

    monkeypatch.setattr(b2_client.boto3, "client", fake_client)
    b2_client.get_s3_client.cache_clear()
    b2_client.get_read_s3_client.cache_clear()
    return captured


def test_upload_client_user_agent(monkeypatch):
    captured = _capture(monkeypatch)
    b2_client.get_s3_client()
    assert captured[0]["config"].user_agent_extra == TOKEN
    assert captured[0]["config"].signature_version == "s3v4"


def test_read_client_user_agent_and_key(monkeypatch):
    monkeypatch.setattr(settings, "b2_read_application_key_id", "read-id")
    monkeypatch.setattr(settings, "b2_read_application_key", "read-secret")
    captured = _capture(monkeypatch)
    b2_client.get_read_s3_client()
    assert captured[0]["config"].user_agent_extra == TOKEN
    assert captured[0]["aws_access_key_id"] == "read-id"
    b2_client.get_read_s3_client.cache_clear()


def test_attribution_token_is_one_value():
    assert b2_client.ATTRIBUTION_TOKEN == TOKEN
    assert serving_env.loader_env()["AWS_SDK_UA_APP_ID"] == TOKEN
