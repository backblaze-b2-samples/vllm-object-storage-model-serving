"""In-memory stand-ins for the B2 model store and the Hugging Face source.

They replace the functions of `app.repo.model_store` / `app.repo.hf_source`
(the repo boundary), so the service layer runs for real with no network.
"""

import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path

from app.repo.hf_source import SourceSnapshot

COMMIT_A = "a" * 40
COMMIT_B = "b" * 40

SOURCE_FILES = {
    "config.json": b'{"model_type": "llama"}',
    "generation_config.json": b"{}",
    "model.safetensors": b"\x00" * 4096,
    "tokenizer.json": b"{}",
    "tokenizer_config.json": b"{}",
    "special_tokens_map.json": b"{}",
    "vocab.json": b"{}",
    "merges.txt": b"#",
    "README.md": b"---\nlicense: apache-2.0\n---\n",
    "pytorch_model.bin": b"pickle",
    "onnx/model.onnx": b"onnx",
    "training_args.bin": b"pickle",
}


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


class FakeStore:
    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.events: list[tuple[str, str]] = []
        self.fail_upload_on: str | None = None
        self.size_override: dict[str, int] = {}

    # model_store API --------------------------------------------------------
    def upload_file(self, local_path: Path, key: str, on_bytes=None) -> None:
        if self.fail_upload_on and key.endswith(self.fail_upload_on):
            raise RuntimeError(f"injected upload failure for {key}")
        data = Path(local_path).read_bytes()
        self.objects[key] = data
        self.events.append(("upload", key))
        if on_bytes:
            on_bytes(len(data))

    def put_json(self, key: str, data: dict) -> None:
        self.objects[key] = json.dumps(data).encode()
        self.events.append(("put_json", key))

    def get_json(self, key: str) -> dict | None:
        data = self.objects.get(key)
        return json.loads(data) if data is not None else None

    def head_size(self, key: str) -> int | None:
        self.events.append(("head", key))
        if key in self.size_override:
            return self.size_override[key]
        data = self.objects.get(key)
        return len(data) if data is not None else None

    def stream_sha256(self, key: str):
        data = self.objects.get(key)
        return (sha(data), len(data)) if data is not None else None

    def list_child_prefixes(self, prefix: str) -> list[str]:
        out = set()
        for key in self.objects:
            if key.startswith(prefix):
                rest = key[len(prefix) :]
                if "/" in rest:
                    out.add(prefix + rest.split("/", 1)[0] + "/")
        return sorted(out)

    def list_objects(self, prefix: str) -> list[dict]:
        now = datetime(2026, 11, 1, tzinfo=UTC)
        return [
            {"Key": k, "Size": len(v), "LastModified": now}
            for k, v in sorted(self.objects.items())
            if k.startswith(prefix)
        ]

    def delete_keys(self, keys: list[str]) -> list[str]:
        for k in keys:
            self.objects.pop(k, None)
            self.events.append(("delete", k))
        return list(keys)

    def install(self, monkeypatch) -> "FakeStore":
        from app.repo import model_store

        for name in (
            "upload_file",
            "put_json",
            "get_json",
            "head_size",
            "stream_sha256",
            "list_child_prefixes",
            "list_objects",
            "delete_keys",
        ):
            monkeypatch.setattr(model_store, name, getattr(self, name))
        return self


class FakeSource:
    def __init__(self, files: dict[str, bytes] | None = None, license_id="apache-2.0"):
        self.files = dict(SOURCE_FILES if files is None else files)
        self.license = license_id
        self.downloaded: list[str] = []
        self.dest: Path | None = None

    def inspect(self, repo_id: str, revision: str) -> SourceSnapshot:
        commit = revision if len(revision) == 40 else COMMIT_A
        return SourceSnapshot(
            repo_id=repo_id,
            commit=commit,
            license=self.license,
            files=[(p, len(d)) for p, d in self.files.items()],
        )

    def download(
        self, repo_id: str, commit: str, paths: list[str], dest: Path, on_progress=None
    ) -> Path:
        self.dest = dest
        written = 0
        for i, p in enumerate(paths, start=1):
            target = dest / p
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(self.files[p])
            self.downloaded.append(p)
            written += len(self.files[p])
            if on_progress:
                on_progress(written, i)
        return dest

    def install(self, monkeypatch) -> "FakeSource":
        from app.repo import hf_source

        monkeypatch.setattr(hf_source, "inspect", self.inspect)
        monkeypatch.setattr(hf_source, "download", self.download)
        return self
