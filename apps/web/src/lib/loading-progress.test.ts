import { describe, expect, it } from "vitest";

import {
  SLOW_LOAD_MS,
  VERY_SLOW_LOAD_MS,
  loadingCopy,
  STARTUP_STEP_COUNT,
  formatElapsed,
  loadingPhase,
  startupStage,
  streamerProgress,
} from "./loading-progress";

describe("loadingPhase", () => {
  it("escalates at the documented thresholds", () => {
    expect(loadingPhase(0)).toBe("starting");
    expect(loadingPhase(SLOW_LOAD_MS - 1)).toBe("starting");
    expect(loadingPhase(SLOW_LOAD_MS)).toBe("slow");
    expect(loadingPhase(VERY_SLOW_LOAD_MS - 1)).toBe("slow");
    expect(loadingPhase(VERY_SLOW_LOAD_MS)).toBe("very-slow");
    expect(loadingPhase(60_000)).toBe("very-slow");
  });
});

describe("loadingCopy", () => {
  it("always returns a visible message naming what is loading", () => {
    for (const elapsed of [0, SLOW_LOAD_MS, VERY_SLOW_LOAD_MS, 30_000]) {
      const { message } = loadingCopy(elapsed, "files");
      expect(message).not.toBe("");
      expect(message).toContain("files");
    }
  });

  it("says nothing extra while the wait is still short", () => {
    expect(loadingCopy(0, "files")).toEqual({
      message: "Loading files…",
      hint: null,
    });
  });

  it("explains the wait once it passes the slow threshold", () => {
    const { message, hint } = loadingCopy(SLOW_LOAD_MS, "files");
    expect(message).toBe("Still loading files…");
    expect(hint).toMatch(/every object/i);
  });

  it("warns that a very long wait is still normal, not hung", () => {
    const { message, hint } = loadingCopy(VERY_SLOW_LOAD_MS, "bucket stats");
    expect(message).toBe("Still loading bucket stats…");
    expect(hint).toMatch(/20 seconds/);
    expect(hint).toMatch(/cached/i);
  });
});

describe("streamerProgress", () => {
  const line = (done: number) =>
    `Loading safetensors using Runai Model Streamer:  42% Completed | ${done}/272 [00:49<00:41,  3.75it/s]`;

  it("reads the newest streamer line from a real vLLM log", () => {
    const lines = ["(Worker pid=89) INFO Loading model from scratch...", line(10), line(115)];
    expect(streamerProgress(lines)).toEqual({ done: 115, total: 272, pct: 42 });
  });

  it("handles tqdm carriage-return redraws on one line", () => {
    expect(streamerProgress([`${line(1)}\r${line(240)}`])?.done).toBe(240);
  });

  it("is null before the streamer starts", () => {
    expect(streamerProgress(["INFO non-default args: {...}"])).toBeNull();
    expect(streamerProgress(undefined)).toBeNull();
  });
});

// Real lines from a vLLM 0.34 CPU-container start (.local/serving/<session>/vllm.log),
// in the time order the API now returns them.
const REAL_START = [
  "W1128 18:46:14.364000 1 torch/_opaque_base.py:6] torch._opaque_base is deprecated",
  "(APIServer pid=1) INFO 11-28 18:46:17 [startup.py:38]  ▄▄ ▄█ █     █     █ ▀▄▀ █  version 0.34.0",
  "(APIServer pid=1) INFO 11-28 18:46:17 [startup.py:96] non-default args: {'model_tag': 's3://bucket/models/x/rev/'}",
  "(APIServer pid=1) INFO 11-28 18:46:32 [model.py:761] Resolved architecture: LlamaForCausalLM",
  "(APIServer pid=1) INFO 11-28 18:46:32 [model.py:2214] Using max model len 2048",
  "(EngineCore pid=70) INFO 11-28 18:46:35 [core.py:153] Initializing a V1 LLM engine (v0.34.0) with config: model='/root/.cache'",
  "(Worker pid=89) INFO 11-28 18:46:38 [standalone_model_runner.py:238] Loading model from scratch...",
  "Loading safetensors using Runai Model Streamer:  42% Completed | 115/272 [00:15<00:17,  8.90it/s]",
  "Loading safetensors using Runai Model Streamer: 100% Completed | 272/272 [00:24<00:00, 11.33it/s]",
  "(Worker pid=89) INFO 11-28 18:47:05 [standalone_model_runner.py:253] Model loading took 0.94 GiB memory and 26.989776 seconds",
  "(Worker pid=89) INFO 11-28 18:47:05 [standalone_model_runner.py:581] Warming up model for the compilation...",
  "(EngineCore pid=70) INFO 11-28 18:47:26 [kv_cache_utils.py:1168] CPU KV cache size: 23,296 tokens, Maximum concurrency for 2,048 tokens per request: 11.38x",
  "(EngineCore pid=70) INFO 11-28 18:47:29 [core.py:458] init engine (profile, create kv cache, warmup model) took 23.86 s",
  "(APIServer pid=1) INFO 11-28 18:47:29 [entry.py:139] Starting vLLM server on http://0.0.0.0:8000",
  "INFO:     Application startup complete.",
];

function stageAt(lastLine: number) {
  return startupStage(REAL_START.slice(0, lastLine + 1));
}

describe("startupStage", () => {
  it("starts at step 1 before vLLM logs anything of its own", () => {
    expect(startupStage(undefined)).toMatchObject({ step: 1, total: STARTUP_STEP_COUNT, detail: null });
    expect(stageAt(0)).toMatchObject({ step: 1, label: "Starting the vLLM container" });
  });

  it("walks every step in order, naming the latest milestone", () => {
    expect(stageAt(2)).toMatchObject({ step: 2, label: "Reading the model config from B2" });
    expect(stageAt(4)).toMatchObject({ step: 3, detail: "Max model length: 2048 tokens" });
    expect(stageAt(7)).toMatchObject({ step: 4, label: "Streaming weights from B2" });
    expect(stageAt(10)).toMatchObject({ step: 5, detail: "Compiling and warming up the model" });
    expect(stageAt(11)).toMatchObject({ step: 5, detail: "KV cache allocated: 23,296 tokens" });
    expect(stageAt(14)).toMatchObject({
      step: 6,
      label: "Starting the HTTP server",
      detail: "Server up; checking /v1/models",
    });
  });

  it("moves to warm-up once every tensor is streamed", () => {
    expect(stageAt(8)).toMatchObject({ step: 5, label: "Warming up (compile, KV cache)" });
  });

  it("never goes back a step", () => {
    const lines = [...REAL_START.slice(0, 8), REAL_START[2]];
    expect(startupStage(lines).step).toBe(4);
  });
});

describe("formatElapsed", () => {
  it("counts seconds, then minutes and zero-padded seconds", () => {
    expect(formatElapsed(0)).toBe("0s");
    expect(formatElapsed(12_400)).toBe("12s");
    expect(formatElapsed(65_000)).toBe("1m 05s");
    expect(formatElapsed(-5)).toBe("0s");
  });
});
