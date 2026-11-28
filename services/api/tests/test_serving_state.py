"""Serving state machine: ready only when /v1/models root equals the selected URI."""

import pytest

from app.config import settings
from app.repo import vllm_client
from app.service import publish, serving
from app.service.serving import IncompleteRevisionError
from app.types import PublishRequest
from tests.fakes import COMMIT_A, COMMIT_B, FakeSource, FakeStore

MODEL = "smollm2-135m-instruct"


@pytest.fixture
def published(monkeypatch):
    monkeypatch.setattr(settings, "b2_bucket_name", "bucket-under-test")
    monkeypatch.setattr(settings, "vllm_startup_timeout_seconds", 2.0)
    monkeypatch.setattr(serving.time, "sleep", lambda _s: None)
    store = FakeStore().install(monkeypatch)
    FakeSource().install(monkeypatch)
    for commit in (COMMIT_A, COMMIT_B):
        inspection, model = publish.check_publishable(
            PublishRequest(repo_id="HuggingFaceTB/SmolLM2-135M-Instruct", revision=commit)
        )
        publish.publish(inspection, model)
    return store


def uri(commit: str) -> str:
    return f"s3://bucket-under-test/models/{MODEL}/{commit}/"


def fake_vllm(monkeypatch, root_for):
    monkeypatch.setattr(vllm_client, "is_healthy", lambda timeout=3.0: True)
    monkeypatch.setattr(
        vllm_client, "list_models", lambda timeout=5.0: [{"id": MODEL, "root": root_for()}]
    )


def test_ready_when_root_matches(fake_serving, published, monkeypatch):
    fake_vllm(monkeypatch, lambda: uri(COMMIT_A))
    status = fake_serving.start(MODEL, COMMIT_A, wait=True)
    assert status.state == "ready"
    assert status.loaded_root == uri(COMMIT_A)
    assert status.source_revision == COMMIT_A
    assert fake_serving.served() == (MODEL, COMMIT_A)


def test_root_mismatch_fails(fake_serving, published, monkeypatch):
    fake_vllm(monkeypatch, lambda: uri(COMMIT_B))
    status = fake_serving.start(MODEL, COMMIT_A, wait=True)
    assert status.state == "failed"
    assert "loaded root" in status.error


def test_switch_stops_then_starts(fake_serving, published, monkeypatch):
    current = {"uri": uri(COMMIT_A)}
    fake_vllm(monkeypatch, lambda: current["uri"])
    fake_serving.start(MODEL, COMMIT_A, wait=True)
    stops_before = fake_serving.runtime.stops
    current["uri"] = uri(COMMIT_B)
    status = fake_serving.start(MODEL, COMMIT_B, wait=True)
    assert fake_serving.runtime.stops == stops_before + 1
    assert status.state == "ready" and status.revision == COMMIT_B
    assert status.source_revision == COMMIT_B
    assert fake_serving.runtime.started[-1]["args"][2] == uri(COMMIT_B)


def test_process_exit_during_startup_fails(fake_serving, published, monkeypatch):
    monkeypatch.setattr(vllm_client, "is_healthy", lambda timeout=3.0: False)
    original_start = fake_serving.runtime.start

    def start_then_exit(*args, **kwargs):
        original_start(*args, **kwargs)
        fake_serving.runtime.info.running = False
        fake_serving.runtime.info.exit_code = 1

    monkeypatch.setattr(fake_serving.runtime, "start", start_then_exit)
    status = fake_serving.start(MODEL, COMMIT_A, wait=True)
    assert status.state == "failed" and "exit code 1" in status.error


def test_timeout_fails(fake_serving, published, monkeypatch):
    monkeypatch.setattr(vllm_client, "is_healthy", lambda timeout=3.0: False)
    clock = iter(range(0, 10_000, 5))
    monkeypatch.setattr(serving.time, "monotonic", lambda: next(clock))
    status = fake_serving.start(MODEL, COMMIT_A, wait=True)
    assert status.state == "failed" and "not ready" in status.error


def test_incomplete_revision_refused(fake_serving, published):
    published.objects.pop(f"models/{MODEL}/{COMMIT_A}/b2-manifest.json")
    with pytest.raises(IncompleteRevisionError):
        fake_serving.start(MODEL, COMMIT_A)
    assert fake_serving.runtime.started == []


@pytest.mark.asyncio
async def test_serve_route_and_delete_refused_while_served(
    client, fake_serving, published, monkeypatch
):
    fake_vllm(monkeypatch, lambda: uri(COMMIT_A))
    fake_serving.start(MODEL, COMMIT_A, wait=True)
    blocked = await client.delete(
        f"/revisions/{MODEL}/{COMMIT_A}", params={"confirm": COMMIT_A[:7]}
    )
    assert blocked.status_code == 409 and blocked.json()["code"] == "delete_refused"
    status = (await client.get("/serving")).json()
    assert status["state"] == "ready"
    stopped = (await client.delete("/serving")).json()
    assert stopped["state"] == "stopped"
    ok = await client.delete(f"/revisions/{MODEL}/{COMMIT_A}", params={"confirm": COMMIT_A[:7]})
    assert ok.status_code == 200
    assert all(k.startswith(f"models/{MODEL}/{COMMIT_A}/") for k in ok.json()["deleted_keys"])
    assert any(k.startswith(f"models/{MODEL}/{COMMIT_B}/") for k in published.objects)


@pytest.mark.asyncio
async def test_serve_incomplete_route_409_and_prompt_not_ready(client, published):
    published.objects.pop(f"models/{MODEL}/{COMMIT_B}/b2-manifest.json")
    resp = await client.post("/serving", json={"model": MODEL, "revision": COMMIT_B})
    assert resp.status_code == 409 and resp.json()["code"] == "incomplete_revision"
    prompt = await client.post("/serving/completions", json={"prompt": "hi"})
    assert prompt.status_code == 409 and prompt.json()["code"] == "not_ready"


@pytest.mark.asyncio
async def test_prompt_reports_the_answering_revision(client, fake_serving, published, monkeypatch):
    fake_vllm(monkeypatch, lambda: uri(COMMIT_A))
    fake_serving.start(MODEL, COMMIT_A, wait=True)
    monkeypatch.setattr(
        vllm_client,
        "chat_completion",
        lambda *a, **k: {
            "choices": [{"message": {"content": "Buckets hold objects."}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 5, "completion_tokens": 4},
        },
    )
    resp = await client.post(
        "/serving/completions", json={"prompt": "hi", "max_tokens": 32, "temperature": 0.7}
    )
    body = resp.json()
    assert resp.status_code == 200
    assert body["text"] == "Buckets hold objects."
    assert body["revision"] == COMMIT_A and body["loaded_root"] == uri(COMMIT_A)
    bad = await client.post("/serving/completions", json={"prompt": "hi", "max_tokens": 50})
    assert bad.status_code == 422
