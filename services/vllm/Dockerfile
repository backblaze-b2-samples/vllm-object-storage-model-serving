# vLLM CPU serving image for linux/arm64 (Apple silicon via Docker, Graviton).
#
# Base: the official vLLM 0.34.0 CPU image for arm64, pinned by digest so a
# re-pushed tag can never change what this sample runs. It ships Python 3.12,
# PyTorch 2.14.0+cpu and vLLM 0.34.0 in /opt/venv.
#
# No model weights, no Hugging Face cache and no volume: `vllm serve` streams
# the weights from a Backblaze B2 prefix with Run:ai Model Streamer
# (`--load-format runai_streamer`). Credentials arrive as environment variables
# at `docker run` time, never baked in.
FROM vllm/vllm-openai-cpu:v0.34.0-arm64@sha256:b520027f79d524e7254b7cb652efbf8f8e05fa792df650c3f3e382a708f889f9

COPY requirements.txt /tmp/vllm-sample-requirements.txt
RUN /opt/venv/bin/pip install --no-cache-dir -r /tmp/vllm-sample-requirements.txt \
    && /opt/venv/bin/python -c "import vllm, runai_model_streamer, torch; print('vllm', vllm.__version__, 'torch', torch.__version__)"

# Offline by construction: every byte of the model comes from the s3:// prefix.
ENV HF_HUB_OFFLINE=1 \
    TRANSFORMERS_OFFLINE=1 \
    AWS_EC2_METADATA_DISABLED=true \
    RUNAI_STREAMER_S3_USE_VIRTUAL_ADDRESSING=0

# KV cache size is passed by the app as --kv-cache-memory-bytes
# (VLLM_CPU_KVCACHE_SPACE in the app config, fractional GiB).
# The app passes the full command (`vllm serve s3://... --load-format runai_streamer ...`).
ENTRYPOINT []
CMD ["vllm", "--version"]
