import { describe, expect, it } from "vitest";

import {
  PUBLISH_DEFAULTS,
  alreadyPublishedRevision,
  publishDefaults,
  publishSchema,
  slugifyRepoId,
  unpublishedDemoCommit,
} from "@/lib/publish-schema";
import { DEMO_MODEL, DEMO_REVISIONS } from "@/lib/demo-revisions";

const valid = {
  repo_id: "HuggingFaceTB/SmolLM2-135M-Instruct",
  revision: "5a33ba103645800d7b3790c4448546c1b73efc71",
  model: "",
  force: false,
};

describe("publishSchema", () => {
  it("accepts a repo and a full commit", () => {
    expect(publishSchema.safeParse(valid).success).toBe(true);
    expect(publishSchema.safeParse({ ...valid, model: "smollm2" }).success).toBe(true);
  });

  it("rejects branches, short hashes and bad repo ids", () => {
    expect(publishSchema.safeParse({ ...valid, revision: "main" }).success).toBe(false);
    expect(publishSchema.safeParse({ ...valid, revision: "5a33ba1" }).success).toBe(false);
    expect(publishSchema.safeParse({ ...valid, repo_id: "no-slash" }).success).toBe(false);
  });

  it("rejects model slugs that could escape a prefix", () => {
    expect(publishSchema.safeParse({ ...valid, model: "../x" }).success).toBe(false);
    expect(publishSchema.safeParse({ ...valid, model: "Upper" }).success).toBe(false);
  });

  it("derives the same slug as the API", () => {
    expect(slugifyRepoId("HuggingFaceTB/SmolLM2-135M-Instruct")).toBe("smollm2-135m-instruct");
  });
});

describe("PUBLISH_DEFAULTS", () => {
  it("prefills a valid, publishable demo revision", () => {
    expect(publishSchema.safeParse(PUBLISH_DEFAULTS).success).toBe(true);
    expect(PUBLISH_DEFAULTS.repo_id).toBe("HuggingFaceTB/SmolLM2-135M-Instruct");
  });
});

describe("already-published detection", () => {
  const [A, B] = DEMO_REVISIONS;
  const published = (commit: string, complete = true) => ({
    model: DEMO_MODEL,
    revision: commit,
    complete,
  });

  it("matches a complete revision under the typed or derived model slug", () => {
    const list = [published(A.commit)];
    expect(alreadyPublishedRevision(list, { ...PUBLISH_DEFAULTS, model: "" })).toBe(list[0]);
    expect(alreadyPublishedRevision(list, PUBLISH_DEFAULTS)).toBe(list[0]);
    expect(alreadyPublishedRevision(list, { ...PUBLISH_DEFAULTS, model: "other" })).toBeUndefined();
    expect(alreadyPublishedRevision([published(A.commit, false)], PUBLISH_DEFAULTS)).toBeUndefined();
    expect(alreadyPublishedRevision(undefined, PUBLISH_DEFAULTS)).toBeUndefined();
  });

  it("prefills the first demo commit that is not published yet", () => {
    expect(publishDefaults(undefined).revision).toBe(A.commit);
    expect(publishDefaults([published(A.commit)]).revision).toBe(B.commit);
    expect(unpublishedDemoCommit([published(A.commit), published(B.commit)])).toBeUndefined();
    expect(publishDefaults([published(A.commit), published(B.commit)]).revision).toBe(A.commit);
  });
});
