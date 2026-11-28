#!/usr/bin/env bash
# Compatibility trial: build the linux/arm64 vLLM CPU image, then publish fixture
# A to B2, serve it from the bucket, prompt it, observe user agents and run the
# negative checks. Writes .local/trial/<timestamp>/trial.json.
#
# Runs natively on arm64 (Apple silicon, Graviton). Never under x86 emulation.
set -euo pipefail
cd "$(dirname "$0")/.."

arch="$(uname -m)"
if [ "$arch" != "arm64" ] && [ "$arch" != "aarch64" ]; then
  echo "trial: this trial validates the linux/arm64 CPU image; host is $arch." >&2
  echo "trial: on a Linux CUDA host use SERVING_RUNTIME=host instead (see README)." >&2
  exit 2
fi
docker info >/dev/null 2>&1 || { echo "trial: Docker is not running." >&2; exit 2; }

docker build --platform linux/arm64 -t "${VLLM_IMAGE:-vllm-object-storage-model-serving/vllm-cpu:0.34.0}" services/vllm
exec services/api/.venv/bin/python services/api/cli.py trial "$@"
