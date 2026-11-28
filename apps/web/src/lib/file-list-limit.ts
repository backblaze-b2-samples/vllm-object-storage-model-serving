/**
 * How many objects `/files` asks for, and the copy that admits it.
 *
 * `GET /files` returns the newest `limit` objects of a prefix (default 100,
 * at most 1000). A shared bucket with thousands of objects therefore shows a
 * small recent slice, and the models root could drop out of it entirely. The
 * browser now lets the user raise the limit ("Load more", up to
 * `FILE_LIST_MAX`) and narrow the listing to a prefix (the models root is one
 * click away), and states the truncation whenever a slice is shown.
 */
export const FILE_LIST_LIMIT = 100;
/** The API's own ceiling for `limit` (services/api/app/service/files.py). */
export const FILE_LIST_MAX = 1000;

/** The limit after one more "Load more" click, or null when already at the API max. */
export function nextFileListLimit(limit: number): number | null {
  return limit >= FILE_LIST_MAX ? null : Math.min(FILE_LIST_MAX, limit + FILE_LIST_LIMIT);
}

function formatCount(value: number): string {
  return new Intl.NumberFormat(undefined).format(value);
}

/**
 * Copy for the truncation notice, or `null` when nothing is being hidden.
 *
 * @param shown  rows currently rendered (the API response length)
 * @param total  bucket-wide object count from `/files/stats`; `undefined` while
 *               that query is still loading or if it failed
 * @param limit  the limit the list was requested with
 */
export function fileListTruncationNotice(
  shown: number,
  total: number | undefined,
  limit: number = FILE_LIST_LIMIT,
): string | null {
  // Fewer rows than the limit means the API had nothing more to give.
  if (shown < limit) return null;

  if (typeof total === "number" && Number.isFinite(total) && total > shown) {
    return `Showing the ${formatCount(shown)} most recent of ${formatCount(
      total,
    )} objects in this bucket. Load more, or open a prefix, to reach older objects.`;
  }

  // Hit the limit but the bucket total is unknown (stats still loading, or it
  // disagrees with the list). Still admit the cap rather than implying "all".
  return `Showing the ${formatCount(
    shown,
  )} most recent objects here. Load more, or open a prefix, to reach older objects.`;
}
