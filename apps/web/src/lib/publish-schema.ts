import { z } from "zod";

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

export const PUBLISH_DEFAULTS: PublishValues = {
  repo_id: "",
  revision: "",
  model: "",
  force: false,
};

/** Mirrors services/api/app/types/model_keys.py::slugify_repo_id. */
export function slugifyRepoId(repoId: string): string {
  const name = (repoId.split("/").pop() ?? "").toLowerCase();
  return name.replace(/[^a-z0-9.-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "");
}
