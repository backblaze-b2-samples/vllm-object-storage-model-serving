"""Live end-to-end self-test (`make test`): real B2, real Docker, real vLLM.

Requires the repo-root configuration with real B2 credentials, a running
Docker daemon and the built image (`make vllm-image`). Everything it writes
lives under `selftest/<run-id>/models/` and is deleted at the end; the test
asserts that prefix is empty afterwards.

Evidence: `.local/selftest/<run-id>/evidence.json` (no credentials).
"""

import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import pytest

API_ROOT = Path(__file__).resolve().parents[1]
if str(API_ROOT) not in sys.path:
    sys.path.insert(0, str(API_ROOT))

from dotenv import load_dotenv  # noqa: E402

load_dotenv(API_ROOT.parents[1] / ".env")

import cli  # noqa: E402
import cli_trial  # noqa: E402
from app.config import settings  # noqa: E402
from app.repo import model_store  # noqa: E402
from app.service import library, publish, revisions  # noqa: E402
from app.service.prompt import send_prompt  # noqa: E402
from app.service.serving import manager  # noqa: E402
from app.types import PromptRequest  # noqa: E402
from app.types import model_keys as mk  # noqa: E402

PROMPT = "Explain object storage in one sentence."


def _preflight() -> None:
    if not (settings.b2_application_key_id and settings.b2_bucket_name and settings.b2_region):
        pytest.skip("real B2 credentials are required (see .env.example)")
    rt = manager().runtime
    if rt.name == "docker" and (not rt.available() or not rt.image_digest()):
        pytest.skip(f"Docker and the image {settings.vllm_image} are required (make vllm-image)")


def _serve_and_check(model: str, revision: str, evidence: dict, label: str) -> None:
    status = manager().start(model, revision, wait=True)
    assert status.state == "ready", f"{label}: {status.error}"
    expected_uri = mk.s3_uri(
        settings.b2_bucket_name, mk.revision_prefix(library.models_root(), model, revision)
    )
    assert status.s3_uri == expected_uri
    assert cli_trial.normalize(status.loaded_root) == cli_trial.normalize(expected_uri)
    manifest = library.read_manifest(model, revision)
    assert manifest is not None and manifest.source.revision == revision
    assert manifest.prefix == mk.revision_prefix(library.models_root(), model, revision)
    _, lines = manager().logs(5000)
    loader = cli_trial.loader_excerpts(lines, expected_uri)
    assert loader["streamer_lines"], "loader log does not name Run:ai Model Streamer"
    assert loader["uri_lines"], "loader log does not name the s3:// URI"
    weight_files = manager().runtime.find_weight_files()
    assert weight_files == [], f"weight files found in the container: {weight_files}"
    result = send_prompt(PromptRequest(prompt=PROMPT, max_tokens=64))
    assert result.text.strip(), "empty completion"
    assert result.revision == revision
    evidence[label] = {
        "status": status.model_dump(mode="json"),
        "loader": loader,
        "weight_files_in_container": weight_files,
        "prompt": result.model_dump(mode="json"),
    }


@pytest.mark.selftest
def test_selftest_vllm_serving(monkeypatch):
    _preflight()
    run_id = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    run_root = f"selftest/{run_id}/models/"
    monkeypatch.setattr(settings, "models_root", run_root)
    fx = cli.load_fixtures()
    model = fx["model"]
    rev_a, rev_b = (fx["revisions"][k]["commit"] for k in ("a", "b"))
    evidence: dict = {
        "run_id": run_id,
        "models_root": run_root,
        "platform": cli_trial.platform_info(),
        "image": cli_trial.image_versions(),
        "runtime": settings.serving_runtime,
        "read_key_configured": settings.read_key_configured,
        "device": "cpu (linux/arm64 container)" if settings.serving_runtime == "docker" else "host",
        "fixtures": {"repo_id": fx["repo_id"], "a": rev_a, "b": rev_b},
    }
    out_dir = settings.local_state_path / "selftest" / run_id
    try:
        # 1. Publish both revisions; every file re-read from B2 matches the manifest.
        evidence["publish"] = {}
        for label, rev in (("a", rev_a), ("b", rev_b)):
            result = cli.publish_one(fx["repo_id"], model, rev, force=False)
            assert result["state"] == "succeeded", result
            verify = revisions.verify_revision(model, rev)
            assert verify.match, verify
            manifest = library.read_manifest(model, rev)
            kinds = {mk.classify_file(f.path) for f in manifest.files}
            assert {"weights", "config", "tokenizer"} <= kinds
            evidence["publish"][label] = {
                "job": result,
                "manifest_files": [f.model_dump() for f in manifest.files],
                "verify_match": verify.match,
            }
        assert not any(publish.staging_root().iterdir()), "local staging dir not cleaned"

        # 2-3. Serve A from B2 with a fresh container, then prompt.
        _serve_and_check(model, rev_a, evidence, "serve_a")
        # 4. Switch: change the prefix to B, restart, confirm, prompt again.
        _serve_and_check(model, rev_b, evidence, "serve_b")
        manager().stop()

        # 5. Negative: a missing prefix and a denied key each fail startup.
        evidence["negative"] = cli_trial.negative_checks(model, rev_a)
        assert all(v["passed"] for v in evidence["negative"].values()), evidence["negative"]
        # User agents observed against the local capture endpoint.
        evidence["user_agents"] = cli_trial.observe_user_agents(model, rev_a)
        evidence["result"] = "passed"
    finally:
        manager().stop()
        # 6. Delete only the keys this run wrote, then assert the run prefix is empty.
        keys = [o["Key"] for o in model_store.list_objects(f"selftest/{run_id}/")]
        evidence["cleanup_deleted_keys"] = len(model_store.delete_keys(keys)) if keys else 0
        remaining = model_store.list_objects(f"selftest/{run_id}/")
        evidence["cleanup_remaining_keys"] = len(remaining)
        evidence.setdefault("result", "failed")
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "evidence.json").write_text(json.dumps(evidence, indent=2, default=str) + "\n")
    assert remaining == []
