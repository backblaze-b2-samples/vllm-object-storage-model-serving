import { z } from "zod";

import { DEMO_MODEL, DEMO_REPO_ID, DEMO_REVISIONS } from "@/lib/demo-revisions";

/**
 * Validation for the "Publish revision" form. The server validates again
 * (slug, 40-hex commit, license, required files); this gives instant feedback.
 */
export const REPO_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
export const MODEL_SLUG_PATTERN = /^[a-z0-9][a-z0-9.-]{1,62}$/;

export const publishSchema = z.object({
  repo_id: z
    .string()
    .trim()
    .regex(REPO_ID_PATTERN, "Use the owner/name form of a Hugging Face model repo"),
  revision: z
    .string()
    .trim()
    .regex(COMMIT_PATTERN, "Use a full 40-character commit hash"),
  model: z
    .string()
    .trim()
    .refine((v) => v === "" || MODEL_SLUG_PATTERN.test(v), {
      message: "2-63 characters: lowercase letters, digits, '.' or '-'",
    }),
  force: z.boolean(),
});

export type PublishValues = z.infer<typeof publishSchema>;

/**
 * The form opens prefilled with the recommended demo revision (SmolLM2 at its
 * pinned commit A), so a first publish is one click. Empty fields with grey
 * placeholders read as already filled, and submitting them only errored.
 */
export const PUBLISH_DEFAULTS: PublishValues = {
  repo_id: DEMO_REPO_ID,
  revision: DEMO_REVISIONS[0].commit,
  model: DEMO_MODEL,
  force: false,
};

/** Query param that opens the publish dialog on /revisions (dashboard CTA). */
export const PUBLISH_PARAM = "publish";
export const PUBLISH_HREF = `/revisions?${PUBLISH_PARAM}=1`;

/** Mirrors services/api/app/types/model_keys.py::slugify_repo_id. */
export function slugifyRepoId(repoId: string): string {
  const name = (repoId.split("/").pop() ?? "").toLowerCase();
  return name.replace(/[^a-z0-9.-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
}

type PublishedRef = { model: string; revision: string; complete: boolean };

/**
 * The complete (manifest-bearing) revision the form would publish over, or
 * undefined. The model slug is the typed one, or the one the API derives from
 * the repo id, so this matches what the server's `manifest_exists` check sees.
 */
export function alreadyPublishedRevision<T extends PublishedRef>(
  revisions: readonly T[] | undefined,
  values: { repo_id: string; revision: string; model: string },
): T | undefined {
  const model = values.model.trim() || slugifyRepoId(values.repo_id.trim());
  const revision = values.revision.trim();
  return (revisions ?? []).find(
    (r) => r.complete && r.model === model && r.revision === revision,
  );
}

/** The first pinned demo commit not yet published, if any. */
export function unpublishedDemoCommit(revisions: readonly PublishedRef[] | undefined) {
  return DEMO_REVISIONS.find(
    (d) =>
      !alreadyPublishedRevision(revisions, {
        repo_id: DEMO_REPO_ID,
        revision: d.commit,
        model: DEMO_MODEL,
      }),
  );
}

/**
 * Form prefill for a dialog opening now: the recommended demo, at the first
 * pinned commit that is not published yet (commit A when neither or both are),
 * so the prefill is not a guaranteed `manifest_exists` refusal.
 */
export function publishDefaults(revisions: readonly PublishedRef[] | undefined): PublishValues {
  const next = unpublishedDemoCommit(revisions);
  return next ? { ...PUBLISH_DEFAULTS, revision: next.commit } : PUBLISH_DEFAULTS;
}
