import { describe, expect, it } from "vitest";

import {
  activePublishJobFor,
  finishedPublishJobs,
  isPublishJobDone,
  publishOverallProgress,
  isTransitionalServingState,
  prefixFromUri,
  publishProgress,
  publishStateLabel,
  servingBadge,
  shortRevision,
  revisionServingBadge,
  currentSessionLines,
} from "@/lib/revision-format";

describe("revision formatting", () => {
  it("shortens a commit to 7 characters", () => {
    expect(shortRevision("5a33ba103645800d7b3790c4448546c1b73efc71")).toBe("5a33ba1");
    expect(shortRevision(null)).toBe("");
  });

  it("maps every serving state to a badge", () => {
    expect(servingBadge("ready")).toEqual({ label: "Ready", variant: "default" });
    expect(servingBadge("starting").variant).toBe("secondary");
    expect(servingBadge("failed").variant).toBe("destructive");
    expect(servingBadge("stopped").label).toBe("Stopped");
    expect(servingBadge(undefined).label).toBe("Stopped");
  });

  it("polls only while starting", () => {
    expect(isTransitionalServingState("starting")).toBe(true);
    expect(isTransitionalServingState("ready")).toBe(false);
  });

  it("knows when a publish job is done and how far it got", () => {
    expect(isPublishJobDone("succeeded")).toBe(true);
    expect(isPublishJobDone("uploading")).toBe(false);
    expect(publishProgress({ state: "uploading", bytes_done: 50, bytes_total: 200 })).toBe(25);
    expect(publishProgress({ state: "succeeded", bytes_done: 0, bytes_total: 0 })).toBe(100);
    expect(publishProgress({ state: "queued", bytes_done: 0, bytes_total: 0 })).toBe(0);
    expect(publishStateLabel("uploading")).toBe("Uploading to B2");
  });

  it("strips the bucket from an s3 URI", () => {
    expect(prefixFromUri("s3://bucket/models/m/abc/")).toBe("models/m/abc/");
  });
});

describe("publish job tracking", () => {
  const job = (job_id: string, state: string, model = "m", revision = "r") => ({
    job_id,
    state,
    model,
    revision,
  });

  it("reports a job as finished only on its running -> done transition", () => {
    const before = [job("a", "uploading"), job("b", "succeeded")];
    const after = [job("a", "succeeded"), job("b", "succeeded")];
    expect(finishedPublishJobs(before, after).map((j) => j.job_id)).toEqual(["a"]);
    // First load (e.g. after a reload) announces nothing.
    expect(finishedPublishJobs(undefined, after)).toEqual([]);
    expect(finishedPublishJobs(after, after)).toEqual([]);
  });

  it("finds the running job for one revision", () => {
    const jobs = [job("x", "failed", "m", "r"), job("y", "downloading", "m", "r")];
    expect(activePublishJobFor(jobs, "m", "r")?.job_id).toBe("y");
    expect(activePublishJobFor(jobs, "m", "other")).toBeUndefined();
    expect(activePublishJobFor(undefined, "m", "r")).toBeUndefined();
  });

  it("maps download to the first half and upload to the second half", () => {
    const at = (state: string, done: number) =>
      publishOverallProgress({ state, bytes_done: done, bytes_total: 100 });
    expect(at("queued", 0)).toBe(0);
    expect(at("downloading", 100)).toBe(50);
    expect(at("uploading", 0)).toBe(50);
    expect(at("uploading", 100)).toBe(99);
    expect(at("verifying", 100)).toBe(99);
    expect(at("succeeded", 0)).toBe(100);
  });
});

describe("revision serving badge", () => {
  const s = (state: string) => ({ state, model: "m", revision: "r" });

  it("says Serving only when vLLM is ready on that revision", () => {
    expect(revisionServingBadge(s("ready"), "m", "r")).toEqual({
      label: "Serving",
      variant: "default",
      busy: false,
    });
    expect(revisionServingBadge(s("starting"), "m", "r")).toEqual({
      label: "Starting",
      variant: "secondary",
      busy: true,
    });
    expect(revisionServingBadge(s("failed"), "m", "r")?.variant).toBe("destructive");
  });

  it("shows nothing for another revision, a stopped server or no status", () => {
    expect(revisionServingBadge(s("ready"), "m", "other")).toBeNull();
    expect(revisionServingBadge(s("stopped"), "m", "r")).toBeNull();
    expect(revisionServingBadge(undefined, "m", "r")).toBeNull();
  });
});

describe("currentSessionLines", () => {
  const logs = { session_id: "new", lines: ["a"] };

  it("keeps lines only from the current session", () => {
    expect(currentSessionLines(logs, "new")).toEqual(["a"]);
    // Right after a switch: a cached/in-flight log of the previous session.
    expect(currentSessionLines({ session_id: "old", lines: ["272/272"] }, "new")).toBeUndefined();
    expect(currentSessionLines(logs, null)).toBeUndefined();
    expect(currentSessionLines(undefined, "new")).toBeUndefined();
  });
});
