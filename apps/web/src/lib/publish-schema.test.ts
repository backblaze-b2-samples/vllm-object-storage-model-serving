import { describe, expect, it } from "vitest";

import { publishSchema, slugifyRepoId } from "@/lib/publish-schema";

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
