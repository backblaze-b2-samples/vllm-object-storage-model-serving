"""Manifest shape and the key/slug/revision validation that keeps keys inside their prefix."""

import pytest

from app.service import publish
from app.types import Manifest, PublishRequest
from app.types import model_keys as mk
from tests.fakes import COMMIT_A, SOURCE_FILES, FakeSource, FakeStore, sha


def test_manifest_shape_and_per_file_sha256(monkeypatch):
    store = FakeStore().install(monkeypatch)
    FakeSource().install(monkeypatch)
    inspection, model = publish.check_publishable(
        PublishRequest(repo_id="HuggingFaceTB/SmolLM2-135M-Instruct", revision=COMMIT_A)
    )
    publish.publish(inspection, model)
    data = store.get_json(mk.manifest_key("models/", model, COMMIT_A))
    manifest = Manifest.model_validate(data)
    assert data["schema_version"] == 1
    assert manifest.source.repo_id == "HuggingFaceTB/SmolLM2-135M-Instruct"
    assert manifest.source.revision == COMMIT_A
    assert manifest.license.id == "apache-2.0"
    assert manifest.license.files == ["README.md"]
    assert manifest.publisher.user_agent == "b2ai-vllm-model-serving"
    assert manifest.publisher.app == "vllm-object-storage-model-serving"
    for entry in manifest.files:
        assert entry.sha256 == sha(SOURCE_FILES[entry.path])
        assert entry.size_bytes == len(SOURCE_FILES[entry.path])
    assert manifest.total_bytes == sum(f.size_bytes for f in manifest.files)


def test_slugify_repo_id():
    assert mk.slugify_repo_id("HuggingFaceTB/SmolLM2-135M-Instruct") == "smollm2-135m-instruct"


@pytest.mark.parametrize("revision", ["main", "a" * 39, "A" * 40, "g" * 40, ""])
def test_revision_must_be_40_hex(revision):
    with pytest.raises(mk.InvalidModelKeyError):
        mk.validate_revision(revision)


@pytest.mark.parametrize("slug", ["..", "a", "Upper", "a/b", "../x", "-lead", "x" * 64])
def test_bad_model_slugs_rejected(slug):
    with pytest.raises(mk.InvalidModelKeyError):
        mk.validate_model_slug(slug)


@pytest.mark.parametrize("path", ["../x", "a/../../b", "/abs", "x\\y", ""])
def test_file_paths_cannot_escape_the_prefix(path):
    with pytest.raises(mk.InvalidModelKeyError):
        mk.file_key("models/", "smollm2-135m-instruct", COMMIT_A, path)


def test_keys_are_built_under_the_models_root():
    assert mk.normalize_models_root("/selftest/run/models") == "selftest/run/models/"
    key = mk.manifest_key("models/", "smollm2-135m-instruct", COMMIT_A)
    assert key == f"models/smollm2-135m-instruct/{COMMIT_A}/b2-manifest.json"
    with pytest.raises(mk.InvalidModelKeyError):
        mk.normalize_models_root("models/../other/")


@pytest.mark.parametrize(
    ("path", "kind"),
    [
        ("model.safetensors", "weights"),
        ("model.safetensors.index.json", "weights"),
        ("config.json", "config"),
        ("tokenizer_config.json", "tokenizer"),
        ("merges.txt", "tokenizer"),
        ("b2-manifest.json", "manifest"),
        ("README.md", "license"),
        ("LICENSE", "license"),
        ("other.txt", "other"),
    ],
)
def test_classify_file(path, kind):
    assert mk.classify_file(path) == kind
