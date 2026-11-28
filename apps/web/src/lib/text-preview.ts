/**
 * Which objects the Bucket Explorer previews as text, and how.
 *
 * `b2-manifest.json`, `config.json`, tokenizer files and model cards are the
 * objects a reader most wants to open in this app, and they used to show
 * "Preview not available". The API returns at most the first 64 KiB
 * (`GET /files-by-key/text`), so even a large text object is cheap to preview.
 */

const TEXT_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "application/x-ndjson",
  "application/xml",
  "application/yaml",
  "application/x-yaml",
  "application/toml",
  "application/javascript",
]);

/** True for text/*, JSON and the other plain-text formats above. */
export function isTextPreviewable(contentType: string | null | undefined): boolean {
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  return type.startsWith("text/") || type.endsWith("+json") || TEXT_TYPES.has(type);
}

/** Pretty-print complete JSON for reading; anything else is shown as is. */
export function formatTextPreview(text: string, contentType: string, truncated: boolean): string {
  const type = contentType.split(";")[0].trim().toLowerCase();
  if (truncated || !(type === "application/json" || type.endsWith("+json"))) return text;
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
