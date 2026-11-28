"""Process adapters that run `vllm serve`: a Docker container or a host process.

Secrets never appear in argv: the Docker runtime passes `-e NAME` (name only)
and puts the value in the docker CLI's own environment, which `docker run`
forwards into the container. The host runtime hands the same mapping to the
child process environment.

`docker` (default) runs the pinned CPU image on `VLLM_PLATFORM` (default
linux/arm64, the validated path).
`host` runs `vllm` from PATH, the documented CUDA path on a Linux GPU host.
"""

import contextlib
import json
import os
import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

from app.config import settings

_CONTAINER_PORT = 8000
_DOCKER_TIMEOUT = 60
_SHM_SIZE = "1g"


class RuntimeStartError(RuntimeError):
    """The serving process could not be launched."""


@dataclass
class ProcessInfo:
    running: bool
    exit_code: int | None
    labels: dict[str, str] = field(default_factory=dict)
    image_id: str | None = None


def _docker(*args: str, env: dict[str, str] | None = None, timeout: int = _DOCKER_TIMEOUT):
    child_env = {**os.environ, **(env or {})}
    return subprocess.run(
        ["docker", *args], env=child_env, capture_output=True, text=True, timeout=timeout
    )


def merge_timestamped(*streams: str) -> list[str]:
    """Merge `docker logs --timestamps` streams by time and drop the timestamps.

    Docker writes a fixed-width RFC 3339 timestamp and one space before each
    line, so the timestamps sort as strings; the sort is stable, so lines that
    share a timestamp keep their order within a stream.
    """
    stamped: list[tuple[str, str]] = []
    for stream in streams:
        for line in stream.splitlines():
            stamp, sep, text = line.partition(" ")
            stamped.append((stamp, text) if sep else (stamp, ""))
    return [text for _, text in sorted(stamped, key=lambda item: item[0])]


class DockerRuntime:
    name = "docker"

    def __init__(self) -> None:
        self.container = settings.vllm_container_name

    def available(self) -> bool:
        if shutil.which("docker") is None:
            return False
        try:
            return _docker("version", "--format", "{{.Server.Version}}", timeout=10).returncode == 0
        except (OSError, subprocess.SubprocessError):
            return False

    def start(
        self,
        vllm_args: list[str],
        env: dict[str, str],
        labels: dict[str, str],
        session_dir: Path,
    ) -> None:
        """`docker run -d` one container. Values of `env` never reach argv."""
        self.stop()
        cmd = [
            "run", "-d", "--platform", settings.vllm_platform, "--name", self.container,
            "-p", f"127.0.0.1:{settings.vllm_port}:{_CONTAINER_PORT}",
            # vLLM's engine allocates a ~160 MiB shared-memory ring buffer;
            # Docker's 64 MiB /dev/shm default fails startup (trial finding).
            "--shm-size", _SHM_SIZE,
        ]  # fmt: skip
        for name in sorted(env):
            cmd += ["-e", name]
        for key, value in sorted(labels.items()):
            cmd += ["--label", f"{key}={value}"]
        cmd += [settings.vllm_image, *vllm_args, "--host", "0.0.0.0", "--port", str(_CONTAINER_PORT)]
        result = _docker(*cmd, env=env, timeout=120)
        if result.returncode != 0:
            raise RuntimeStartError(f"docker run failed: {result.stderr.strip()[-500:]}")

    def stop(self) -> None:
        # The container is created without --rm so a failed start keeps its
        # logs for evidence; stopping removes it.
        with contextlib.suppress(OSError, subprocess.SubprocessError):
            _docker("rm", "-f", self.container)

    def inspect(self) -> ProcessInfo | None:
        try:
            result = _docker("inspect", self.container)
        except (OSError, subprocess.SubprocessError):
            return None
        if result.returncode != 0:
            return None
        data = json.loads(result.stdout)[0]
        state = data.get("State", {})
        return ProcessInfo(
            running=bool(state.get("Running")),
            exit_code=None if state.get("Running") else state.get("ExitCode"),
            labels=data.get("Config", {}).get("Labels") or {},
            image_id=data.get("Image"),
        )

    def logs(self, tail: int) -> list[str]:
        """The container's last `tail` lines, stdout and stderr in the order written.

        `docker logs` hands the two streams back separately; vLLM writes its
        INFO lines to stdout and torch warnings plus the streamer's progress bar
        to stderr, so concatenating them put every stderr line after the last
        stdout line. `--timestamps` lets the two be merged chronologically.
        """
        try:
            result = _docker("logs", "--timestamps", "--tail", str(tail), self.container)
        except (OSError, subprocess.SubprocessError):
            return []
        return merge_timestamped(result.stdout, result.stderr)[-tail:]

    def find_weight_files(self) -> list[str]:
        """Every *.safetensors file on the container's filesystem outside site-packages.

        The image ships one library data file (compressed_tensors'
        hadamards.safetensors, present in a fresh container too), so Python
        package data is excluded; any model weight file would be elsewhere.
        """
        result = _docker(
            "exec", self.container, "find", "/", "-xdev", "-name", "*.safetensors", "-type", "f",
            "-not", "-path", "*/site-packages/*",
            timeout=120,
        )  # fmt: skip
        return [line for line in result.stdout.splitlines() if line.strip()]

    def image_digest(self) -> str | None:
        try:
            result = _docker("image", "inspect", "--format", "{{.Id}}", settings.vllm_image)
        except (OSError, subprocess.SubprocessError):
            return None
        if result.returncode != 0:
            return None
        return result.stdout.strip() or None


class HostRuntime:
    """`vllm serve` from PATH (Linux CUDA host). State lives in this process."""

    name = "host"

    def __init__(self) -> None:
        self._proc: subprocess.Popen | None = None
        self._labels: dict[str, str] = {}
        self._log_path: Path | None = None

    def available(self) -> bool:
        return shutil.which("vllm") is not None

    def start(self, vllm_args, env, labels, session_dir: Path) -> None:
        self.stop()
        session_dir.mkdir(parents=True, exist_ok=True)
        self._log_path = session_dir / "vllm.log"
        log = open(self._log_path, "w")  # noqa: SIM115 - owned by the child for its lifetime
        args = [*vllm_args, "--host", "127.0.0.1", "--port", str(settings.vllm_port)]
        try:
            self._proc = subprocess.Popen(
                args, env={**os.environ, **env}, stdout=log, stderr=subprocess.STDOUT
            )
        except OSError as e:
            raise RuntimeStartError(f"could not start vllm: {e}") from e
        self._labels = dict(labels)

    def stop(self) -> None:
        if self._proc and self._proc.poll() is None:
            self._proc.terminate()
            try:
                self._proc.wait(timeout=30)
            except subprocess.TimeoutExpired:
                self._proc.kill()
        self._proc = None

    def inspect(self) -> ProcessInfo | None:
        if self._proc is None:
            return None
        code = self._proc.poll()
        return ProcessInfo(running=code is None, exit_code=code, labels=self._labels)

    def logs(self, tail: int) -> list[str]:
        if not self._log_path or not self._log_path.exists():
            return []
        return self._log_path.read_text(errors="replace").splitlines()[-tail:]

    def find_weight_files(self) -> list[str]:
        return []  # no container filesystem to inspect on the host path

    def image_digest(self) -> str | None:
        return None


def make_runtime(name: str) -> DockerRuntime | HostRuntime:
    if name == "host":
        return HostRuntime()
    if name == "docker":
        return DockerRuntime()
    raise ValueError(f"SERVING_RUNTIME must be 'docker' or 'host', got {name!r}")
