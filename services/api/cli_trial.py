"""The compatibility trial (`make trial` -> `cli.py trial`) and shared evidence helpers.

Runs on the local machine against the real bucket:

1. record host, Docker and image versions;
2. publish fixture A (reused if already published) and serve it from B2 in a
   fresh container; request one completion; check the loader log names the
   streamer and the s3:// URI and that no weight file exists in the container;
3. user-agent observation against `scripts/ua_probe.py` (dummy credentials);
4. negative checks: a missing prefix and a denied key must each fail startup;
5. write `.local/trial/<timestamp>/trial.json`.

The helpers are reused by the live self-test (live_tests/).
"""

import json
import platform
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

from app.config import settings
from app.repo import docker_probe
from app.repo.vllm_runtime import make_runtime
from app.service import serving_env
from app.service.serving import manager
from app.types import model_keys as mk

API_ROOT = Path(__file__).resolve().parent
PROBE_NET = "vllm-oss-trial-net"
PROBE_NAME = "vllm-oss-ua-probe"
DUMMY_KEY_ID = "probe-dummy-key-id"
DUMMY_KEY = "probe-dummy-secret"  # never a real credential; the probe sees only headers


def _sh(*cmd: str) -> str:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, timeout=30).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def platform_info() -> dict:
    return {
        "machine": platform.machine(),
        "system": platform.system(),
        "os_version": _sh("sw_vers", "-productVersion") or platform.release(),
        "cpu": _sh("sysctl", "-n", "machdep.cpu.brand_string") or platform.processor(),
        "docker_client": _sh("docker", "version", "--format", "{{.Client.Version}}"),
        "docker_server": _sh("docker", "version", "--format", "{{.Server.Version}}"),
        "docker_server_platform": _sh("docker", "info", "--format", "{{.OSType}}/{{.Architecture}}"),
        "docker_vm_memory_bytes": _sh("docker", "info", "--format", "{{.MemTotal}}"),
        "docker_vm_cpus": _sh("docker", "info", "--format", "{{.NCPU}}"),
    }


def image_versions() -> dict:
    script = (
        "import json, importlib.metadata as m, torch, vllm;"
        "print(json.dumps({'vllm': vllm.__version__, 'torch': torch.__version__,"
        "'runai_model_streamer': m.version('runai-model-streamer'),"
        "'runai_model_streamer_s3': m.version('runai-model-streamer-s3'),"
        "'boto3': m.version('boto3')}))"
    )
    code, out = docker_probe.run_once("vllm-oss-version-probe", ["python3", "-c", script], {})
    versions = {}
    if code == 0:
        versions = json.loads(out.strip().splitlines()[-1])
    return {
        "image": settings.vllm_image,
        "image_id": make_runtime("docker").image_digest(),
        "base": "vllm/vllm-openai-cpu:v0.34.0-arm64@sha256:b520027f79d524e7254b7cb652efbf8f8e05fa792df650c3f3e382a708f889f9",
        **versions,
    }


def normalize(uri: str | None) -> str:
    return (uri or "").rstrip("/")


def loader_excerpts(lines: list[str], uri: str) -> dict:
    """The loader log lines that prove where the weights came from."""
    streamer = [ln for ln in lines if "Runai Model Streamer" in ln or "runai_streamer" in ln]
    return {
        "streamer_lines": [ln.strip()[:300] for ln in streamer[:2] + streamer[-1:]],
        "uri_lines": [ln.strip()[:300] for ln in lines if uri in ln][:3],
        "load_lines": [ln.strip()[:300] for ln in lines if "Model loading took" in ln],
        "dtype_lines": [
            ln.split("dtype=")[1].split(",")[0] for ln in lines if "dtype=" in ln
        ][:1],
    }


def observe_user_agents(model: str, revision: str) -> dict:
    """Run vLLM and the bare streamer against the capture endpoint; return the headers seen."""
    prefix = mk.revision_prefix(mk.normalize_models_root(settings.models_root), model, revision)
    uri = mk.s3_uri(settings.b2_bucket_name, prefix)
    env = serving_env.loader_env(DUMMY_KEY_ID, DUMMY_KEY)
    env["AWS_ENDPOINT_URL"] = f"http://{PROBE_NAME}:9000"
    docker_probe.ensure_network(PROBE_NET)
    docker_probe.start_sidecar(
        PROBE_NAME, PROBE_NET, str(API_ROOT / "scripts"),
        ["python3", "/probe/ua_probe.py", "--port", "9000"],
    )  # fmt: skip
    runs = {}
    try:
        code, out = docker_probe.run_once(
            "vllm-oss-ua-vllm", serving_env.vllm_args(uri, model), env, PROBE_NET, timeout=240
        )
        runs["vllm_serve"] = {"exit_code": code, "tail": out[-600:]}
        stream = (
            "from runai_model_streamer import SafetensorsStreamer\n"
            "with SafetensorsStreamer() as s:\n"
            f"    s.stream_file('{uri}model.safetensors')\n"
            "    for _ in s.get_tensors(): pass\n"
        )
        code, out = docker_probe.run_once(
            "vllm-oss-ua-streamer", ["python3", "-c", stream], env, PROBE_NET, timeout=120
        )
        runs["streamer_direct"] = {"exit_code": code, "tail": out[-600:]}
        records = [
            json.loads(line)
            for line in docker_probe.sidecar_output(PROBE_NAME).splitlines()
            if line.startswith("{")
        ]
    finally:
        docker_probe.remove(PROBE_NAME)
        docker_probe.remove_network(PROBE_NET)
    agents = sorted({r.get("user_agent") or "" for r in records})
    return {
        "requests_captured": len(records),
        "distinct_user_agents": agents,
        "app_id_present": [serving_env.ATTRIBUTION_TOKEN in a for a in agents],
        "sample_requests": records[:6],
        "runs": runs,
    }


def negative_checks(model: str, revision: str) -> dict:
    """A missing prefix and a denied key must each fail startup (never ready)."""
    out = {}
    missing = mk.revision_prefix(mk.normalize_models_root(settings.models_root), model, "0" * 40)
    s = manager().start(model, revision, wait=True, prefix_override=missing)
    out["missing_prefix"] = {"state": s.state, "error": s.error, "passed": s.state == "failed"}
    manager().stop()
    s = manager().start(model, revision, wait=True, key_id="denied-key-id", key="denied-key")
    out["denied_key"] = {"state": s.state, "error": s.error, "passed": s.state == "failed"}
    manager().stop()
    return out


def run_trial(args) -> int:
    from app.service.prompt import send_prompt
    from app.types import PromptRequest
    from cli import emit, load_fixtures, publish_one

    fx = load_fixtures()
    model, rev = fx["model"], fx["revisions"]["a"]["commit"]
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    out_dir = settings.local_state_path / "trial" / stamp
    out_dir.mkdir(parents=True, exist_ok=True)
    trial: dict = {"started_at": stamp, "platform": platform_info(), "image": image_versions()}
    trial["publish"] = publish_one(fx["repo_id"], model, rev, force=False)

    status = manager().start(model, rev, wait=True)
    trial["serve"] = status.model_dump(mode="json")
    _, lines = manager().logs(5000)
    trial["loader"] = loader_excerpts(lines, status.s3_uri or "")
    if status.state == "ready":
        trial["weight_files_in_container"] = manager().runtime.find_weight_files()
        result = send_prompt(PromptRequest(prompt="Explain object storage in one sentence."))
        trial["prompt"] = result.model_dump(mode="json")
    manager().stop()

    if not args.skip_ua_probe:
        trial["user_agents"] = observe_user_agents(model, rev)
    trial["negative"] = negative_checks(model, rev)
    trial["read_key_configured"] = settings.read_key_configured
    trial["result"] = (
        "passed"
        if status.state == "ready"
        and trial.get("prompt", {}).get("text")
        and not trial.get("weight_files_in_container")
        and all(v["passed"] for v in trial["negative"].values())
        else "failed"
    )
    (out_dir / "trial.json").write_text(json.dumps(trial, indent=2, default=str) + "\n")
    emit({"trial": str(out_dir / "trial.json"), "result": trial["result"]})
    return 0 if trial["result"] == "passed" else 1


if __name__ == "__main__":
    sys.exit(0)
