"""The publish safety rule: every file and size check before the manifest, manifest LAST."""

import pytest

from app.service import publish
from app.service.publish import ManifestExistsError, NotPublishableError
from app.types import PublishRequest
from app.types import model_keys as mk
from tests.fakes import COMMIT_A, SOURCE_FILES, FakeSource, FakeStore

REPO = "HuggingFaceTB/SmolLM2-135M-Instruct"
MODEL = "smollm2-135m-instruct"


@pytest.fixture
def store(monkeypatch):
    return FakeStore().install(monkeypatch)


@pytest.fixture
def source(monkeypatch):
    return FakeSource().install(monkeypatch)


def _publish(force: bool = False):
    inspection, model = publish.check_publishable(
        PublishRequest(repo_id=REPO, revision=COMMIT_A, force=force)
    )
    return publish.publish(inspection, model)


def test_manifest_written_after_every_upload_and_size_check(store, source):
    manifest = _publish()
    manifest_key = mk.manifest_key("models/", MODEL, COMMIT_A)
    kinds = [kind for kind, _ in store.events]
    last_upload = max(i for i, k in enumerate(kinds) if k == "upload")
    last_head = max(i for i, k in enumerate(kinds) if k == "head")
    put_index = store.events.index(("put_json", manifest_key))
    assert last_upload < last_head < put_index == len(store.events) - 1
    assert manifest.prefix == f"models/{MODEL}/{COMMIT_A}/"
    assert {f.path for f in manifest.files} == {
        "config.json",
        "generation_config.json",
        "model.safetensors",
        "tokenizer.json",
        "tokenizer_config.json",
        "special_tokens_map.json",
        "vocab.json",
        "merges.txt",
        "README.md",
    }


def test_pickle_and_nested_files_are_never_published(store, source):
    _publish()
    keys = list(store.objects)
    assert not any(k.endswith(".bin") or "/onnx/" in k for k in keys)
    assert "pytorch_model.bin" not in source.downloaded


def test_failure_mid_upload_leaves_no_manifest(store, source):
    store.fail_upload_on = "tokenizer.json"
    with pytest.raises(RuntimeError, match="injected"):
        _publish()
    assert mk.manifest_key("models/", MODEL, COMMIT_A) not in store.objects


def test_size_mismatch_leaves_no_manifest(store, source):
    store.size_override[mk.file_key("models/", MODEL, COMMIT_A, "model.safetensors")] = 1
    with pytest.raises(RuntimeError, match="size check failed"):
        _publish()
    assert mk.manifest_key("models/", MODEL, COMMIT_A) not in store.objects


def test_existing_manifest_conflicts_unless_forced(store, source):
    _publish()
    with pytest.raises(ManifestExistsError):
        _publish()
    manifest = _publish(force=True)
    assert manifest.files


@pytest.mark.parametrize(
    ("drop", "reason"),
    [
        ("config.json", "config.json is missing"),
        ("tokenizer.json", "no tokenizer files"),
        ("model.safetensors", "no *.safetensors weights"),
    ],
)
def test_missing_required_files_are_not_publishable(monkeypatch, store, drop, reason):
    files = dict(SOURCE_FILES)
    files.pop(drop)
    if drop == "tokenizer.json":
        files.pop("vocab.json")
    FakeSource(files).install(monkeypatch)
    with pytest.raises(NotPublishableError) as exc:
        _publish()
    assert any(reason in r for r in exc.value.reasons)


def test_missing_license_is_not_publishable(monkeypatch, store):
    FakeSource(license_id=None).install(monkeypatch)
    with pytest.raises(NotPublishableError, match="license"):
        _publish()


def test_temp_dir_removed_on_success_and_failure(store, source):
    _publish()
    assert source.dest is not None and not source.dest.exists()
    store.fail_upload_on = "config.json"
    with pytest.raises(RuntimeError):
        _publish(force=True)
    assert not source.dest.exists()
    assert list(publish.staging_root().iterdir()) == []


@pytest.mark.asyncio
async def test_publish_route_status_codes(client, store, source):
    ok = await client.post("/revisions", json={"repo_id": REPO, "revision": COMMIT_A})
    assert ok.status_code == 202
    job_id = ok.json()["job_id"]
    for _ in range(50):
        job = (await client.get(f"/publish-jobs/{job_id}")).json()
        if job["state"] in ("succeeded", "failed"):
            break
        import asyncio

        await asyncio.sleep(0.05)
    assert job["state"] == "succeeded", job
    again = await client.post("/revisions", json={"repo_id": REPO, "revision": COMMIT_A})
    assert again.status_code == 409
    assert again.json()["code"] == "manifest_exists"


def test_publish_reports_download_progress_then_resets_for_upload(store, source):
    events: list[dict] = []
    inspection, model = publish.check_publishable(PublishRequest(repo_id=REPO, revision=COMMIT_A))
    publish.publish(inspection, model, progress=lambda **f: events.append(f))
    total = sum(f.size_bytes for f in inspection.files if f.included)
    downloads = [e for e in events if "bytes_done" in e and "state" not in e]
    upload_start = next(i for i, e in enumerate(events) if e.get("state") == "uploading")
    during_download = [e for e in downloads if events.index(e) < upload_start]
    # Download progress advances file by file before the upload starts...
    assert [e["files_done"] for e in during_download] == list(range(1, len(during_download) + 1))
    assert during_download[-1]["bytes_done"] == total
    # ...and the upload stage starts its own counters from zero.
    assert events[upload_start]["files_done"] == 0
    assert events[upload_start]["bytes_done"] == 0


@pytest.mark.asyncio
async def test_publish_jobs_list_includes_running_and_finished_jobs(client, store, source):
    import asyncio

    ok = await client.post("/revisions", json={"repo_id": REPO, "revision": COMMIT_A})
    job_id = ok.json()["job_id"]
    for _ in range(50):
        jobs = (await client.get("/publish-jobs")).json()
        if jobs and jobs[0]["state"] in ("succeeded", "failed"):
            break
        await asyncio.sleep(0.05)
    assert [j["job_id"] for j in jobs] == [job_id]
    assert jobs[0]["model"] == MODEL and jobs[0]["state"] == "succeeded"
