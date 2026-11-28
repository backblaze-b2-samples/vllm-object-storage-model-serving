"""One-shot Docker helpers for the compatibility trial (`cli.py trial`).

Used only for the user-agent observation and the in-image version probe: a
private network, a sidecar capture container and short-lived runs of the vLLM
image. Like `vllm_runtime`, secret values travel only in the docker CLI's
environment (`-e NAME`), never in argv.
"""

import os
import subprocess

from app.config import settings


def _docker(*args: str, env: dict[str, str] | None = None, timeout: int = 120):
    return subprocess.run(
        ["docker", *args],
        env={**os.environ, **(env or {})},
        capture_output=True,
        text=True,
        timeout=timeout,
    )


def ensure_network(name: str) -> None:
    if _docker("network", "inspect", name).returncode != 0:
        _docker("network", "create", name)


def remove_network(name: str) -> None:
    _docker("network", "rm", name)


def start_sidecar(name: str, network: str, mount_dir: str, command: list[str]) -> None:
    _docker("rm", "-f", name)
    result = _docker(
        "run", "-d", "--platform", "linux/arm64", "--name", name, "--network", network,
        "-v", f"{mount_dir}:/probe:ro", "--entrypoint", command[0],
        settings.vllm_image, *command[1:],
    )  # fmt: skip
    if result.returncode != 0:
        raise RuntimeError(f"sidecar failed: {result.stderr.strip()[-300:]}")


def sidecar_output(name: str) -> str:
    result = _docker("logs", name)
    return result.stdout


def remove(name: str) -> None:
    _docker("rm", "-f", name)


def run_once(
    name: str,
    command: list[str],
    env: dict[str, str],
    network: str | None = None,
    timeout: int = 180,
) -> tuple[int | None, str]:
    """Run the vLLM image once; returns (exit code or None on timeout, output tail)."""
    args = ["run", "--rm", "--name", name, "--platform", "linux/arm64", "--shm-size", "1g"]
    if network:
        args += ["--network", network]
    for var in sorted(env):
        args += ["-e", var]
    args += [settings.vllm_image, *command]
    try:
        result = _docker(*args, env=env, timeout=timeout)
    except subprocess.TimeoutExpired as e:
        remove(name)
        out = e.stdout.decode(errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
        return None, out[-4000:]
    return result.returncode, (result.stdout + result.stderr)[-4000:]
