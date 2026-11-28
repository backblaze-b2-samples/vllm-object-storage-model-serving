/**
 * The two pinned fixture revisions, mirrored from `fixtures/models.yaml` (the
 * file the CLI and `make demo` read). `demo-revisions.test.ts` asserts the two
 * stay equal, so this copy cannot drift.
 */
export const DEMO_REPO_ID = "HuggingFaceTB/SmolLM2-135M-Instruct";
export const DEMO_MODEL = "smollm2-135m-instruct";
export const DEMO_REVISIONS = [
  { label: "A", commit: "5a33ba103645800d7b3790c4448546c1b73efc71" },
  { label: "B", commit: "12fd25f77366fa6b3b4b768ec3050bf629380bac" },
] as const;
