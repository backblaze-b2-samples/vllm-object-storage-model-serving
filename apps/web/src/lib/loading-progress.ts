/**
 * Copy for a wait that can take seconds, and escalates when it does.
 *
 * A skeleton alone is a lie past a few seconds: `/files` and the dashboard both
 * need a full bucket listing, which measured 2.8s-21s on a 16k-object bucket.
 * The old UI put "Loading files..." in an `sr-only` paragraph, so a sighted user
 * saw six pulsing bars and nothing else — at 20s there was no way to tell "still
 * listing 16,000 objects" from "hung".
 *
 * Pure on purpose (a component owns the clock) so the thresholds and wording are
 * unit-testable.
 */

/** A wait longer than this stops being "instant" and gets an explanation. */
export const SLOW_LOAD_MS = 4_000;
/** A wait longer than this needs to say the number could be very large. */
export const VERY_SLOW_LOAD_MS = 12_000;

export type LoadingPhase = "starting" | "slow" | "very-slow";

export interface LoadingCopy {
  /** Always shown next to the spinner. Never empty. */
  message: string;
  /** Extra explanation once the wait is long enough to need one. */
  hint: string | null;
}

export function loadingPhase(elapsedMs: number): LoadingPhase {
  if (elapsedMs >= VERY_SLOW_LOAD_MS) return "very-slow";
  if (elapsedMs >= SLOW_LOAD_MS) return "slow";
  return "starting";
}

/**
 * Visible loading copy for `subject` (e.g. "files", "bucket stats").
 *
 * @param elapsedMs how long the wait has been running
 * @param subject   what is being loaded, lowercase, used mid-sentence
 */
export function loadingCopy(elapsedMs: number, subject: string): LoadingCopy {
  switch (loadingPhase(elapsedMs)) {
    case "very-slow":
      return {
        message: `Still loading ${subject}…`,
        hint: "This bucket holds a lot of objects, and listing all of them can take 20 seconds or more the first time. The result is cached, so the next load is fast.",
      };
    case "slow":
      return {
        message: `Still loading ${subject}…`,
        hint: "Listing every object in the bucket — this takes a few seconds on a large bucket.",
      };
    default:
      return { message: `Loading ${subject}…`, hint: null };
  }
}

/** Weight-loading progress parsed from the vLLM loader log. */
export interface StreamerProgress {
  done: number;
  total: number;
  /** 0-100, rounded. */
  pct: number;
}

// "Loading safetensors using Runai Model Streamer:  42% Completed | 115/272 [00:49<00:41, 3.75it/s]"
const STREAMER_LINE = /Loading safetensors[^|]*\|\s*(\d+)\/(\d+)/;

/**
 * The latest Run:ai Model Streamer progress line in `lines`, or null before the
 * streamer has started (vLLM spends its first tens of seconds on engine setup).
 * Pure so the parsing is unit-tested against real log lines.
 */
export function streamerProgress(lines: readonly string[] | undefined): StreamerProgress | null {
  for (let i = (lines?.length ?? 0) - 1; i >= 0; i--) {
    // tqdm redraws with carriage returns: the newest state is the last segment.
    const segments = (lines as readonly string[])[i].split("\r");
    for (let j = segments.length - 1; j >= 0; j--) {
      const m = STREAMER_LINE.exec(segments[j]);
      if (m) {
        const done = Number(m[1]);
        const total = Number(m[2]);
        if (total <= 0) continue;
        return { done, total, pct: Math.min(100, Math.round((done / total) * 100)) };
      }
    }
  }
  return null;
}

/** Where a starting vLLM server is, read from its own log lines. */
export interface StartupStage {
  /** 1-based step number, for "Step 2 of 6". */
  step: number;
  total: number;
  label: string;
  /** The latest milestone vLLM logged within the step, in plain words. */
  detail: string | null;
  /** True during the weight-streaming step (the one with a tensor progress bar). */
  streaming: boolean;
}

// The steps a vLLM start goes through, each entered at the first log line that
// matches. Patterns are taken from real vLLM 0.34 CPU-container logs (saved
// under .local/serving/<session>/vllm.log); measured on an arm64 laptop with
// SmolLM2-135M: container ~5s, config ~15s, engine ~6s, streaming ~27s,
// warm-up ~24s, server ~1s.
const STARTUP_STEPS: { label: string; enter: RegExp | null }[] = [
  { label: "Starting the vLLM container", enter: null },
  { label: "Reading the model config from B2", enter: /non-default args|\[startup\.py/ },
  { label: "Initializing the engine", enter: /Resolved architecture|Initializing a V1 LLM engine/ },
  { label: "Streaming weights from B2", enter: /Loading safetensors|Loading model from scratch/ },
  { label: "Warming up (compile, KV cache)", enter: /Model loading took|Warming up model/ },
  { label: "Starting the HTTP server", enter: /Starting vLLM server|Application startup complete/ },
];

export const STARTUP_STEP_COUNT = STARTUP_STEPS.length;
const STREAMING_STEP = 4;
const WARM_UP_STEP = 5;

const MILESTONES: { pattern: RegExp; text: (m: RegExpExecArray) => string }[] = [
  { pattern: /non-default args/, text: () => "vLLM started; fetching config.json and the tokenizer" },
  { pattern: /Resolved architecture: (\S+)/, text: (m) => `Architecture: ${m[1]}` },
  { pattern: /Using max model len (\d+)/, text: (m) => `Max model length: ${m[1]} tokens` },
  { pattern: /Initializing a V1 LLM engine/, text: () => "Engine process started" },
  { pattern: /Loading model from scratch/, text: () => "Loading the model" },
  { pattern: /Model loading took .* and ([\d.]+) seconds/, text: (m) => `Weights loaded in ${Math.round(Number(m[1]))}s` },
  { pattern: /Warming up model/, text: () => "Compiling and warming up the model" },
  { pattern: /Warming up done/, text: () => "Warm-up done" },
  { pattern: /KV cache size: ([\d,]+) tokens/, text: (m) => `KV cache allocated: ${m[1]} tokens` },
  { pattern: /init engine .* took ([\d.]+) s/, text: (m) => `Engine initialized in ${Math.round(Number(m[1]))}s` },
  { pattern: /Starting vLLM server/, text: () => "HTTP server starting" },
  { pattern: /Application startup complete/, text: () => "Server up; checking /v1/models" },
];

/**
 * The startup step and latest milestone for the current session's log lines.
 * Pure (the component owns the clock) so it is unit-tested against real lines.
 */
export function startupStage(lines: readonly string[] | undefined): StartupStage {
  let index = 0;
  let detail: string | null = null;
  for (const line of lines ?? []) {
    for (let i = STARTUP_STEPS.length - 1; i > index; i--) {
      if (STARTUP_STEPS[i].enter?.test(line)) {
        index = i;
        break;
      }
    }
    for (const { pattern, text } of MILESTONES) {
      const m = pattern.exec(line);
      if (m) detail = text(m);
    }
  }
  // All tensors streamed but the "Model loading took" line not logged yet.
  const progress = streamerProgress(lines);
  if (index === STREAMING_STEP - 1 && progress && progress.done >= progress.total) {
    index = WARM_UP_STEP - 1;
  }
  return {
    step: index + 1,
    total: STARTUP_STEPS.length,
    label: STARTUP_STEPS[index].label,
    detail,
    streaming: index === STREAMING_STEP - 1,
  };
}

/** `12s`, `1m 05s`: an elapsed-time counter that visibly advances every second. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, "0")}s` : `${seconds}s`;
}
