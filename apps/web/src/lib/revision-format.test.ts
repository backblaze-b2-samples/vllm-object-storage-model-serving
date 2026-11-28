import { describe, expect, it } from "vitest";

import {
  isPublishJobDone,
  isTransitionalServingState,
  prefixFromUri,
  publishProgress,
  publishStateLabel,
  servingBadge,
  shortRevision,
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
