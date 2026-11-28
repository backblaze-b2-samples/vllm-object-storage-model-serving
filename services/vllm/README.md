# vLLM CPU serving image

The container the control API starts to serve a model revision straight from a
Backblaze B2 prefix. It holds no model weights, no Hugging Face cache and no
volume: `vllm serve s3://<bucket>/<models_root>/<model>/<revision>/` streams the
safetensors tensors from B2 into memory with Run:ai Model Streamer
(`--load-format runai_streamer`). Credentials arrive as environment variables at
`docker run` time and are never baked into the image.

## Base image and pins

| What | Value |
| --- | --- |
| Base image | `vllm/vllm-openai-cpu:v0.34.0-arm64` |
| Base digest | `sha256:b520027f79d524e7254b7cb652efbf8f8e05fa792df650c3f3e382a708f889f9` |
| vLLM | `0.34.0` (ships Python 3.12 and PyTorch 2.14.0+cpu in `/opt/venv`) |
| Run:ai Model Streamer | `runai-model-streamer[s3]` `0.17.3` ([requirements.txt](requirements.txt)) |

The base is pinned by digest, so a re-pushed tag cannot change what the sample
runs. `requirements.txt` reinstalls the streamer at the exact pin the base
already ships: the pin is explicit, and the build fails loudly if the base ever
drifts. The build ends by importing `vllm`, `runai_model_streamer` and `torch`.

The image sets `HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`,
`AWS_EC2_METADATA_DISABLED=true` and `RUNAI_STREAMER_S3_USE_VIRTUAL_ADDRESSING=0`:
every byte of the model comes from the `s3://` prefix, never from the Hub.

## Build

```bash
make vllm-image      # docker build --platform linux/arm64 -t $(IMAGE) services/vllm
```

The tag defaults to `vllm-object-storage-model-serving/vllm-cpu:0.34.0`; set
`VLLM_IMAGE` in `.env` if you tag it differently.

## Platform

The image is `linux/arm64`: Apple silicon through Docker Desktop or Colima, or a
Linux arm64 host such as Graviton. Never run it under x86 emulation on a Mac.
On a Linux x86_64 host with AVX512, build the same two pins on top of vLLM's own
x86 CPU image instead, point `VLLM_IMAGE` at it and set
`VLLM_PLATFORM=linux/amd64` (the app passes this value to `docker run
--platform`). On a CUDA host, skip Docker and use `SERVING_RUNTIME=host`; see
the root README, "CUDA deployment".

## Runtime flags the app adds

The control API (`services/api/app/repo/vllm_runtime.py` and
`services/api/app/service/serving_env.py`) builds the full `docker run`; the
image's own `CMD` only prints the vLLM version.

| Flag or variable | Value | Why |
| --- | --- | --- |
| `--platform` | `VLLM_PLATFORM`, default `linux/arm64` | Native architecture only, never emulation |
| `--shm-size` | `1g` | vLLM's engine allocates a ~160 MiB shared-memory ring buffer; Docker's 64 MiB default fails startup |
| `-p` | `127.0.0.1:<VLLM_PORT>:8000` | OpenAI-compatible API on localhost only |
| `--kv-cache-memory-bytes` | from `VLLM_CPU_KVCACHE_SPACE` (GiB, fractions allowed, default 0.5) | vLLM's own variable takes whole GiB only, and 1 GiB does not fit next to the engine in a 4 GiB Docker VM |
| `RUNAI_STREAMER_S3_TIMEOUT` | the streamer retry window | Bounds how long a stalled B2 read retries before the load fails |
| `AWS_ENDPOINT_URL`, `AWS_REGION` | derived from `B2_REGION` | Points the streamer at the B2 S3 endpoint |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | the read-only serving key (falls back to the upload key) | Passed as `-e NAME` only; values never reach argv or logs |
