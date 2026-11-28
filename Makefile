# Thin wrappers around services/api/cli.py (same service layer as the API).
# Every target reads the repo-root configuration file. See README "Commands".
PY := services/api/.venv/bin/python
CLI := $(PY) services/api/cli.py
IMAGE ?= vllm-object-storage-model-serving/vllm-cpu:0.34.0
REPO ?=
REVISION ?=
MODEL ?=
FIXTURE ?= a
PROMPT ?= Explain object storage in one sentence.

.PHONY: setup vllm-image trial select publish serve prompt switch verify-revision stop status logs list test demo verify

setup:            ## install web + API dependencies and create the local config file
	pnpm run setup

vllm-image:       ## build the pinned linux/arm64 vLLM CPU image
	docker build --platform linux/arm64 -t $(IMAGE) services/vllm

trial:            ## compatibility trial on this machine (writes .local/trial/)
	bash scripts/trial.sh

select:           ## show and re-check the pinned fixture revisions
	$(CLI) select

publish:          ## make publish REPO=org/name REVISION=<commit> [MODEL=slug]  (or FIXTURE=a|b|all)
	@if [ -n "$(REVISION)" ]; then $(CLI) publish --repo "$(REPO)" --revision "$(REVISION)" $(if $(MODEL),--model $(MODEL),); \
	else $(CLI) publish --fixture $(FIXTURE); fi

serve:            ## make serve MODEL=slug REVISION=<commit>  (or FIXTURE=a|b)
	@if [ -n "$(REVISION)" ]; then $(CLI) serve --model "$(MODEL)" --revision "$(REVISION)"; \
	else $(CLI) serve --fixture $(FIXTURE); fi

switch:           ## make switch FIXTURE=b  (or MODEL=... REVISION=...)
	@if [ -n "$(REVISION)" ]; then $(CLI) switch --model "$(MODEL)" --revision "$(REVISION)"; \
	else $(CLI) switch --fixture $(if $(filter a,$(FIXTURE)),b,$(FIXTURE)); fi

prompt:           ## make prompt PROMPT="..."
	$(CLI) prompt "$(PROMPT)"

verify-revision:  ## re-read every file of a revision from B2 and compare sha256
	@if [ -n "$(REVISION)" ]; then $(CLI) verify --model "$(MODEL)" --revision "$(REVISION)"; \
	else $(CLI) verify --fixture $(FIXTURE); fi

stop:             ## stop the vLLM server
	$(CLI) stop

status:
	$(CLI) status

logs:
	$(CLI) logs

list:
	$(CLI) list

test:             ## live end-to-end self-test (real B2 + Docker + the built image)
	cd services/api && .venv/bin/python -m pytest live_tests/test_selftest_vllm_serving.py -m selftest -s

demo:             ## publish fixture A, serve it from B2, prompt once, stop
	$(CLI) demo --prompt "$(PROMPT)"

verify:           ## offline gates (alias of pnpm verify)
	pnpm verify
