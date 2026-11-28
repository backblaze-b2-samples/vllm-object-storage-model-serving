// Single source of truth for app identity. Rename here to rebrand a clone of this starter.
export const APP_NAME = "vLLM Object Storage Model Serving";
export const APP_DESCRIPTION =
  "Publish pinned model revisions to Backblaze B2 and serve them with vLLM straight from the bucket";

/**
 * URL- and storage-safe form of APP_NAME ("My Sample App" -> "my-sample-app").
 * Derived, never declared a second time: anything that needs an app-namespaced
 * identifier (a `localStorage` key, a cache prefix) builds on this, so a
 * rebrand cannot leave one stale copy behind for a grep to miss.
 */
export const APP_SLUG = APP_NAME.toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "");
