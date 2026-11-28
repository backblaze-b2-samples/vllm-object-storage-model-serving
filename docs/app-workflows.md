<!-- last_verified: 2026-11-28 -->
# App Workflows

User journeys inside the application. The CLI (`make ...`) runs the same
journeys against the same service layer; the commands are noted per section.

## Publish a Model Revision

- User opens `/revisions` and clicks **Publish revision**
- Enters a Hugging Face repo (`HuggingFaceTB/SmolLM2-135M-Instruct`), a full 40-character commit and, optionally, a model name; clicks **Inspect**
- The dialog shows the resolved commit, the model-card license and every source file, with excluded files struck through (pickle weights, nested folders) and any reasons that block publishing
- **Publish** starts a background job; the dialog follows it live: downloading, uploading to B2 (bytes and files), checking sizes on B2, published. The manifest is written last, so a job that fails midway leaves an "Incomplete" revision that cannot be served
- **Publish demo revisions** publishes the two pinned SmolLM2 commits from `fixtures/models.yaml`; an already-published one is reported and skipped
- On the revision page, **Verify checksums** re-reads every file from B2 and compares it with the manifest; **Delete revision** asks for the 7-character short revision and removes only that prefix (disabled while it is served)
- CLI: `make publish FIXTURE=a|b|all` or `make publish REPO=... REVISION=...`; `make verify-revision`
- See: [Model Publishing](features/model-publishing.md)

## Serve and Switch Revisions

- User opens `/serving` (or clicks **Serve this revision** on a revision page)
- Picks a model and one of its complete revisions (defaults: the served or first model, newest revision) and clicks **Start serving**
- The status card shows `Starting`, the selected `s3://` prefix and the loader log, which follows Run:ai Model Streamer's progress as it streams the weights from B2 (a few minutes on a CPU laptop)
- When vLLM answers `/v1/models` with a root equal to the selected prefix, the status turns `Ready` and shows the loaded root and the manifest's source commit
- Picking another revision and clicking **Switch to this revision** stops the container and starts a new one on the new prefix; the same checks run again
- **Stop** removes the container. A failed start (missing prefix, denied key, timeout) shows `Failed` with the error and keeps the loader log
- CLI: `make serve FIXTURE=a`, `make switch FIXTURE=b`, `make stop`, `make logs`
- See: [Model Serving](features/model-serving.md)

## Send a Prompt

- With the server `Ready`, user types a prompt, picks max tokens (16/32/64/128) and temperature (0.0/0.7), prefilled from Settings, and clicks **Send**
- The answer shows the text and which revision answered (`model@short`), the loaded `s3://` root, tokens and latency
- The last answer is kept in this browser and shown on the dashboard
- CLI: `make prompt PROMPT="..."`
- See: [Prompt Playground](features/prompt-playground.md)

## Browse the Library

- User opens `/library`: every object under `MODELS_ROOT`, grouped model -> revision -> files, each file tagged weights, config, tokenizer, license or manifest
- A revision without its manifest is flagged incomplete; each revision links to its detail page
- Any file can be downloaded through a short-lived presigned URL
- See: [Library](features/library.md)

## Browse the Bucket

- User opens `/files`: the whole bucket as a tree, including objects this app did not write
- Clicking a file previews it and offers download and delete; the detail panel recomputes MD5 and SHA-256 for files up to 100 MB (weights are verified against their manifest instead)
- See: [Bucket Explorer](features/file-browser.md)

## View Dashboard

- User opens `/`: counts of models and revisions, bytes stored on B2, the serving state and revision, the five newest revisions and the last prompt answered in this browser
- Serving state refreshes on its own (every 2s while starting)
- See: [Dashboard](features/dashboard.md)

## Change Preferences

- User opens `/settings`, picks a theme and the default max tokens and temperature for the prompt form, and saves; the theme applies immediately and the defaults are stored in this browser
- The read-only **Server** card shows the models root, runtime, image, vLLM and streamer versions, and whether a read-only serving key is configured
- See: [Settings](features/settings.md)
