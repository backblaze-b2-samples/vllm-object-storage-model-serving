"""B2_* -> loader environment mapping, the docker argv shape, and secrets kept out of argv."""

import pytest

from app.config import settings
from app.repo import vllm_runtime
from app.service import serving_env

UPLOAD_ID, UPLOAD_KEY = "upload-key-id-123456", "upload-secret-abcdef"
READ_ID, READ_KEY = "read-key-id-654321", "read-secret-fedcba"
URI = "s3://bucket/models/smollm2-135m-instruct/" + "a" * 40 + "/"


@pytest.fixture
def creds(monkeypatch):
    monkeypatch.setattr(settings, "b2_application_key_id", UPLOAD_ID)
    monkeypatch.setattr(settings, "b2_application_key", UPLOAD_KEY)
    monkeypatch.setattr(settings, "b2_region", "region-under-test")
    monkeypatch.setattr(settings, "b2_read_application_key_id", "")
    monkeypatch.setattr(settings, "b2_read_application_key", "")


def test_upload_key_fallback_is_flagged(creds):
    key_id, key, uses_upload = serving_env.serving_credentials()
    assert (key_id, key, uses_upload) == (UPLOAD_ID, UPLOAD_KEY, True)


def test_read_key_preferred(creds, monkeypatch):
    monkeypatch.setattr(settings, "b2_read_application_key_id", READ_ID)
    monkeypatch.setattr(settings, "b2_read_application_key", READ_KEY)
    env = serving_env.loader_env()
    assert env["AWS_ACCESS_KEY_ID"] == READ_ID
    assert env["AWS_SECRET_ACCESS_KEY"] == READ_KEY
    assert serving_env.serving_credentials()[2] is False


def test_loader_env_mapping(creds):
    env = serving_env.loader_env()
    assert env["AWS_ENDPOINT_URL"] == "https://s3.region-under-test.backblazeb2.com"
    assert env["AWS_REGION"] == env["AWS_DEFAULT_REGION"] == "region-under-test"
    assert env["AWS_EC2_METADATA_DISABLED"] == "true"
    assert env["RUNAI_STREAMER_S3_USE_VIRTUAL_ADDRESSING"] == "0"
    assert env["RUNAI_STREAMER_S3_TIMEOUT"] == "120"
    assert env["AWS_SDK_UA_APP_ID"] == "b2ai-vllm-model-serving"
    assert env["HF_HUB_OFFLINE"] == env["TRANSFORMERS_OFFLINE"] == "1"
    assert not any(k.startswith("B2_") for k in env)


def test_vllm_args_shape_has_no_secret(creds):
    args = serving_env.vllm_args(URI, "smollm2-135m-instruct")
    assert args[:3] == ["vllm", "serve", URI]
    assert args[args.index("--load-format") + 1] == "runai_streamer"
    assert args[args.index("--served-model-name") + 1] == "smollm2-135m-instruct"
    assert args[args.index("--kv-cache-memory-bytes") + 1] == str(int(0.5 * 1024**3))
    assert UPLOAD_KEY not in " ".join(args) and UPLOAD_ID not in " ".join(args)


def test_docker_run_passes_secret_names_only(creds, monkeypatch, tmp_path):
    calls = []

    class Done:
        returncode = 0
        stdout = stderr = ""

    def fake_docker(*args, env=None, timeout=60):
        calls.append((list(args), dict(env or {})))
        return Done()

    monkeypatch.setattr(vllm_runtime, "_docker", fake_docker)
    env = serving_env.loader_env()
    vllm_runtime.DockerRuntime().start(
        serving_env.vllm_args(URI, "m"), env, {"org.backblaze.sample.model": "m"}, tmp_path
    )
    argv, child_env = calls[-1]
    joined = " ".join(argv)
    assert argv[:2] == ["run", "-d"]
    assert "--platform" in argv and "linux/arm64" in argv
    assert "--shm-size" in argv
    assert "-e" in argv and "AWS_SECRET_ACCESS_KEY" in argv
    assert UPLOAD_KEY not in joined and UPLOAD_ID not in joined
    assert child_env["AWS_SECRET_ACCESS_KEY"] == UPLOAD_KEY
    assert f"127.0.0.1:{settings.vllm_port}:8000" in argv
    assert settings.vllm_image in argv and URI in argv


def test_unknown_runtime_rejected():
    with pytest.raises(ValueError):
        vllm_runtime.make_runtime("kubernetes")


def test_docker_platform_is_configurable(creds, monkeypatch, tmp_path):
    calls = []

    class Done:
        returncode = 0
        stdout = stderr = ""

    def fake_docker(*args, env=None, timeout=60):
        calls.append(list(args))
        return Done()

    monkeypatch.setattr(vllm_runtime, "_docker", fake_docker)
    monkeypatch.setattr(settings, "vllm_platform", "linux/amd64")
    vllm_runtime.DockerRuntime().start(
        serving_env.vllm_args(URI, "m"), serving_env.loader_env(), {}, tmp_path
    )
    argv = calls[-1]
    assert argv[argv.index("--platform") + 1] == "linux/amd64"
    assert "linux/arm64" not in argv


def test_docker_logs_merge_stdout_and_stderr_in_time_order(monkeypatch):
    # vLLM's INFO lines go to stdout, torch warnings and the streamer bar to
    # stderr: concatenating the streams put every stderr line last.
    class Result:
        stdout = (
            "2026-11-28T18:46:17.688577588Z (APIServer pid=1) INFO banner\n"
            "2026-11-28T18:46:32.917372040Z (APIServer pid=1) INFO Resolved architecture\n"
        )
        stderr = (
            "2026-11-28T18:46:14.364157724Z W torch warning\n"
            "2026-11-28T18:46:41.130085538Z Loading safetensors 0/272\n"
            "2026-11-28T18:46:41.130085538Z \n"
        )

    calls = []

    def fake_docker(*args, env=None, timeout=60):
        calls.append(args)
        return Result()

    monkeypatch.setattr(vllm_runtime, "_docker", fake_docker)
    lines = vllm_runtime.DockerRuntime().logs(4)
    assert "--timestamps" in calls[0]
    assert lines == [
        "(APIServer pid=1) INFO banner",
        "(APIServer pid=1) INFO Resolved architecture",
        "Loading safetensors 0/272",
        "",
    ]
