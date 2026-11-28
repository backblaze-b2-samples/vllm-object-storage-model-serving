import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

import { DEMO_MODEL, DEMO_REPO_ID, DEMO_REVISIONS } from "@/lib/demo-revisions";

const FIXTURES = fileURLToPath(new URL("../../../../fixtures/models.yaml", import.meta.url));

describe("demo revisions", () => {
  it("match fixtures/models.yaml", () => {
    const yaml = readFileSync(FIXTURES, "utf8");
    expect(yaml).toContain(`repo_id: ${DEMO_REPO_ID}`);
    expect(yaml).toContain(`model: ${DEMO_MODEL}`);
    for (const rev of DEMO_REVISIONS) {
      expect(yaml).toContain(`commit: ${rev.commit}`);
    }
  });
});
