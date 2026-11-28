"""The single vLLM serving session: start, switch (stop + restart), readiness, stop.

The running container is the source of truth for *what* is served (its labels
carry model, revision, s3 URI and session id), so the API and the CLI see the
same session. In-process state adds the transitional `starting` and `failed`
states and the error text.

Readiness: vLLM `/health`, then `/v1/models`, whose `root` must equal the
selected `s3://` URI; that URI is compared with the manifest's prefix and
source revision before the session is reported `ready`.
"""

import logging
import threading
import time
import uuid
from datetime import UTC, datetime

from app.config import settings
from app.repo import vllm_client
from app.repo.vllm_runtime import RuntimeStartError, make_runtime
from app.service import serving_env
from app.service.library import Served, models_root, read_manifest
from app.types import ServerConfig, ServingStatus
from app.types import model_keys as mk

logger = logging.getLogger(__name__)

LABEL = "org.backblaze.sample."


class IncompleteRevisionError(RuntimeError):
    """The revision has no manifest (unpublished or interrupted publish)."""


class ServingConflictError(RuntimeError):
    """The requested action conflicts with the current serving state."""


def normalize_uri(uri: str | None) -> str:
    return (uri or "").rstrip("/")


class ServingManager:
    def __init__(self) -> None:
        self.runtime = make_runtime(settings.serving_runtime)
        self._lock = threading.RLock()
        self._status: ServingStatus | None = None
        self._secrets: list[str] = []

    # ---- status -------------------------------------------------------
    def status(self) -> ServingStatus:
        with self._lock:
            if self._status and self._status.state in ("starting", "failed"):
                return self._status
            info = self.runtime.inspect()
            if info is None or not info.running:
                if self._status and self._status.state == "ready":
                    self._status = self._status.model_copy(
                        update={"state": "failed", "error": "vLLM process exited"}
                    )
                    return self._status
                return self._status if self._status else self._stopped()
            if self._status and self._status.session_id == info.labels.get(LABEL + "session"):
                return self._status
            return self._rehydrate(info.labels)

    def _stopped(self) -> ServingStatus:
        return ServingStatus(state="stopped", runtime=self.runtime.name, image=self._image())

    def _image(self) -> str | None:
        return settings.vllm_image if self.runtime.name == "docker" else None

    def _rehydrate(self, labels: dict[str, str]) -> ServingStatus:
        """Adopt a session started by another process (the CLI or a restarted API)."""
        uri = labels.get(LABEL + "s3-uri")
        root = self._loaded_root(labels.get(LABEL + "model"))
        self._status = ServingStatus(
            state="ready" if root and normalize_uri(root) == normalize_uri(uri) else "starting",
            runtime=self.runtime.name,
            model=labels.get(LABEL + "model"),
            revision=labels.get(LABEL + "revision"),
            source_revision=labels.get(LABEL + "source-revision"),
            s3_uri=uri,
            loaded_root=root,
            served_model_name=labels.get(LABEL + "model"),
            session_id=labels.get(LABEL + "session"),
            vllm_version=settings.vllm_version,
            streamer_version=settings.streamer_version,
            image=self._image(),
        )
        return self._status

    def _loaded_root(self, served_name: str | None) -> str | None:
        if not vllm_client.is_healthy():
            return None
        try:
            models = vllm_client.list_models()
        except vllm_client.VllmClientError:
            return None
        match = next((m for m in models if m.get("id") == served_name), None)
        return match.get("root") if match else None

    def served(self) -> Served:
        s = self.status()
        if s.state in ("starting", "ready") and s.model and s.revision:
            return (s.model, s.revision)
        return None

    # ---- start / switch / stop ----------------------------------------
    def start(
        self,
        model: str,
        revision: str,
        wait: bool = False,
        key_id: str | None = None,
        key: str | None = None,
        prefix_override: str | None = None,
    ) -> ServingStatus:
        """Start (or switch to) `model@revision`. A switch stops then restarts.

        `prefix_override` / `key_id` / `key` exist for the negative checks in
        `make trial` and the self-test (missing prefix, denied key).
        """
        mk.validate_model_slug(model)
        mk.validate_revision(revision)
        manifest = None
        if prefix_override is None:
            manifest = read_manifest(model, revision)
            if manifest is None:
                raise IncompleteRevisionError(
                    f"{model}@{mk.short_revision(revision)} has no manifest; publish it first"
                )
        prefix = prefix_override or mk.revision_prefix(models_root(), model, revision)
        if manifest and manifest.prefix != prefix:
            raise IncompleteRevisionError("manifest prefix does not match its location")
        uri = mk.s3_uri(settings.b2_bucket_name, prefix)
        env = serving_env.loader_env(key_id, key)
        session_id = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ-") + uuid.uuid4().hex[:6]
        labels = {
            LABEL + "model": model,
            LABEL + "revision": revision,
            LABEL + "source-revision": manifest.source.revision if manifest else "",
            LABEL + "s3-uri": uri,
            LABEL + "session": session_id,
        }
        with self._lock:
            self.runtime.stop()  # one container at a time: a switch is stop + start
            self._secrets = serving_env.secret_values(env)
            self._status = ServingStatus(
                state="starting",
                runtime=self.runtime.name,
                model=model,
                revision=revision,
                source_revision=manifest.source.revision if manifest else None,
                s3_uri=uri,
                served_model_name=model,
                session_id=session_id,
                started_at=datetime.now(UTC),
                vllm_version=settings.vllm_version,
                streamer_version=settings.streamer_version,
                image=self._image(),
            )
            try:
                self.runtime.start(
                    serving_env.vllm_args(uri, model), env, labels, self.session_dir(session_id)
                )
            except RuntimeStartError as e:
                return self._fail(session_id, str(e))
        if wait:
            self._wait_ready(session_id)
        else:
            threading.Thread(
                target=self._wait_ready, args=(session_id,), name="vllm-ready", daemon=True
            ).start()
        return self.status()

    def _fail(self, session_id: str, error: str) -> ServingStatus:
        with self._lock:
            if self._status and self._status.session_id == session_id:
                self._status = self._status.model_copy(update={"state": "failed", "error": error})
            self.save_logs(session_id)
            return self._status or self._stopped()

    def _wait_ready(self, session_id: str) -> None:
        deadline = time.monotonic() + settings.vllm_startup_timeout_seconds
        while time.monotonic() < deadline:
            with self._lock:
                current = self._status
            if not current or current.session_id != session_id or current.state != "starting":
                return  # superseded by a switch or a stop
            info = self.runtime.inspect()
            if info is None or not info.running:
                code = info.exit_code if info else None
                self._fail(session_id, f"vLLM exited during startup (exit code {code})")
                return
            root = self._loaded_root(current.served_model_name)
            if root is not None:
                if normalize_uri(root) != normalize_uri(current.s3_uri):
                    self._fail(session_id, f"loaded root {root!r} != selected {current.s3_uri!r}")
                    self.runtime.stop()
                    return
                with self._lock:
                    self._status = current.model_copy(
                        update={"state": "ready", "loaded_root": root, "ready_at": datetime.now(UTC)}
                    )
                self.save_logs(session_id)
                logger.info("vLLM ready: %s", current.s3_uri)
                return
            time.sleep(2)
        self._fail(session_id, f"not ready within {settings.vllm_startup_timeout_seconds:.0f}s")
        self.runtime.stop()

    def stop(self) -> ServingStatus:
        with self._lock:
            session_id = self._status.session_id if self._status else None
            if session_id:
                self.save_logs(session_id)
            self.runtime.stop()
            self._status = None
            return self._stopped()

    # ---- logs ---------------------------------------------------------
    def session_dir(self, session_id: str):
        return settings.local_state_path / "serving" / session_id

    def logs(self, tail: int = 200) -> tuple[str | None, list[str]]:
        status = self.status()
        lines = self.runtime.logs(tail) if self.runtime.inspect() else []
        if not lines and status.session_id:
            path = self.session_dir(status.session_id) / "vllm.log"
            if path.exists():
                lines = path.read_text(errors="replace").splitlines()[-tail:]
        secrets = self._secrets or serving_env.secret_values(serving_env.loader_env())
        return status.session_id, [serving_env.redact(line, secrets) for line in lines]

    def save_logs(self, session_id: str) -> None:
        if self.runtime.name != "docker" or self.runtime.inspect() is None:
            return
        secrets = self._secrets or serving_env.secret_values(serving_env.loader_env())
        lines = [serving_env.redact(line, secrets) for line in self.runtime.logs(5000)]
        path = self.session_dir(session_id)
        path.mkdir(parents=True, exist_ok=True)
        (path / "vllm.log").write_text("\n".join(lines) + "\n")


_manager: ServingManager | None = None
_manager_lock = threading.Lock()


def manager() -> ServingManager:
    global _manager
    with _manager_lock:
        if _manager is None:
            _manager = ServingManager()
        return _manager


_docker_cache: tuple[float, bool] | None = None


def docker_available() -> bool:
    """Cached for 10s so /health polling does not spawn a docker CLI each time."""
    global _docker_cache
    now = time.monotonic()
    if _docker_cache and now - _docker_cache[0] < 10:
        return _docker_cache[1]
    rt = manager().runtime
    ok = rt.available() if rt.name == "docker" else make_runtime("docker").available()
    _docker_cache = (now, ok)
    return ok


def server_config() -> ServerConfig:
    return ServerConfig(
        models_root=models_root(),
        serving_runtime=settings.serving_runtime,
        vllm_image=settings.vllm_image,
        vllm_port=settings.vllm_port,
        vllm_version=settings.vllm_version,
        streamer_version=settings.streamer_version,
        read_key_configured=settings.read_key_configured,
        attribution_token=serving_env.ATTRIBUTION_TOKEN,
    )
