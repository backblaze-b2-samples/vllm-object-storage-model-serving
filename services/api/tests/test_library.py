"""Library, revision listing and verify over the in-memory store."""

import pytest

from app.config import settings
from app.service import library, publish, revisions
from app.types import PublishRequest
from tests.fakes import COMMIT_A, COMMIT_B, FakeSource, FakeStore

MODEL = "smollm2-135m-instruct"


@pytest.fixture
def store(monkeypatch):
    monkeypatch.setattr(settings, "b2_bucket_name", "bucket-under-test")
    store = FakeStore().install(monkeypatch)
    FakeSource().install(monkeypatch)
    for commit in (COMMIT_A, COMMIT_B):
        inspection, model = publish.check_publishable(
            PublishRequest(repo_id="HuggingFaceTB/SmolLM2-135M-Instruct", revision=commit)
        )
        publish.publish(inspection, model)
    return store


def test_revisions_and_models(store):
    store.objects[f"models/{MODEL}/{'c' * 40}/config.json"] = b"{}"  # incomplete
    store.objects["models/not a slug/x"] = b"x"
    revs = library.list_revisions()
    by_rev = {r.revision: r for r in revs}
    assert set(by_rev) == {COMMIT_A, COMMIT_B, "c" * 40}
    assert by_rev[COMMIT_A].complete and by_rev[COMMIT_A].license == "apache-2.0"
    assert not by_rev["c" * 40].complete
    assert by_rev[COMMIT_A].s3_uri == f"s3://bucket-under-test/models/{MODEL}/{COMMIT_A}/"
    assert by_rev[COMMIT_A].file_count == 9  # manifest not counted
    models = library.list_models()
    assert [m.model for m in models] == [MODEL]
    assert models[0].revision_count == 3


def test_library_entries_grouped_and_classified(store):
    entries = library.library_entries(MODEL, COMMIT_A)
    assert {e.revision for e in entries} == {COMMIT_A}
    kinds = {e.path: e.kind for e in entries}
    assert kinds["model.safetensors"] == "weights"
    assert kinds["b2-manifest.json"] == "manifest"
    assert kinds["tokenizer.json"] == "tokenizer"


def test_revision_detail_carries_hashes(store):
    detail = library.get_revision(MODEL, COMMIT_A, served=(MODEL, COMMIT_A))
    assert detail.is_serving
    assert detail.manifest is not None
    hashed = [f for f in detail.files if f.sha256]
    assert len(hashed) == 9


def test_verify_detects_tampering(store):
    assert revisions.verify_revision(MODEL, COMMIT_A).match
    store.objects[f"models/{MODEL}/{COMMIT_A}/config.json"] = b"tampered"
    result = revisions.verify_revision(MODEL, COMMIT_A)
    assert not result.match
    bad = [f for f in result.files if not f.match]
    assert [f.path for f in bad] == ["config.json"]


def test_verify_requires_manifest(store):
    with pytest.raises(revisions.ManifestMissingError):
        revisions.verify_revision(MODEL, "d" * 40)


def test_delete_requires_short_revision(store):
    with pytest.raises(revisions.DeleteRefusedError):
        revisions.delete_revision(MODEL, COMMIT_A, "wrong", served=None)
    result = revisions.delete_revision(MODEL, COMMIT_A, COMMIT_A[:7], served=None)
    assert result.deleted_keys[0].endswith("b2-manifest.json")  # manifest first
    assert not any(k.startswith(f"models/{MODEL}/{COMMIT_A}/") for k in store.objects)


@pytest.mark.asyncio
async def test_library_and_revision_routes(client, store):
    lib = await client.get("/library", params={"model": MODEL})
    assert lib.status_code == 200 and len(lib.json()) == 20
    detail = await client.get(f"/revisions/{MODEL}/{COMMIT_B}")
    assert detail.status_code == 200 and detail.json()["complete"] is True
    missing = await client.get(f"/revisions/{MODEL}/{'e' * 40}")
    assert missing.status_code == 404
    bad = await client.get(f"/revisions/{MODEL}/main")
    assert bad.status_code == 422
    verify = await client.post(f"/revisions/{MODEL}/{COMMIT_B}/verify")
    assert verify.status_code == 200 and verify.json()["match"] is True
    models = await client.get("/models")
    assert models.json()[0]["repo_id"] == "HuggingFaceTB/SmolLM2-135M-Instruct"
    server = (await client.get("/settings/server")).json()
    assert server["attribution_token"] == "b2ai-vllm-model-serving"
    assert server["vllm_version"] == "0.34.0" and server["streamer_version"] == "0.17.3"
