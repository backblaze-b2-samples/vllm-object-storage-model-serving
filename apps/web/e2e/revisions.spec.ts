import { expect, test, type Page, type Route } from "@playwright/test";

/**
 * Revision lifecycle smoke test with the API mocked at the network layer, so it
 * runs without B2 credentials, Docker or a model download. The real end-to-end
 * path (B2 + vLLM) is the live self-test, `make test`.
 */

const MODEL = "smollm2-135m-instruct";
const REV_A = "5a33ba103645800d7b3790c4448546c1b73efc71";
const URI_A = `s3://bucket/models/${MODEL}/${REV_A}/`;

const revisionA = {
  model: MODEL,
  revision: REV_A,
  repo_id: "HuggingFaceTB/SmolLM2-135M-Instruct",
  prefix: `models/${MODEL}/${REV_A}/`,
  s3_uri: URI_A,
  file_count: 9,
  total_bytes: 272442914,
  license: "apache-2.0",
  published_at: "2026-11-28T14:34:56Z",
  complete: true,
  is_serving: false,
};

// The web app (:3000) calls the API (:8000) cross-origin, so mocked responses
// need the CORS headers the real API sends, and preflights need an answer.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "Content-Type, Authorization",
};

function json(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    headers: CORS,
    body: JSON.stringify(body),
  });
}

async function mockApi(page: Page) {
  let serving: Record<string, unknown> = { state: "stopped", runtime: "docker" };
  await page.route(/:8000\//, async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const path = url.pathname.replace(/^\/api/, "");
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (path === "/health") {
      return json(route, {
        status: "healthy",
        b2_connected: true,
        serving_state: serving.state,
        docker_available: true,
      });
    }
    if (path === "/models") {
      return json(route, [
        { model: MODEL, repo_id: revisionA.repo_id, revision_count: 1, total_bytes: 272442914 },
      ]);
    }
    if (path === "/revisions" && method === "GET") return json(route, [revisionA]);
    if (path === "/serving" && method === "POST") {
      serving = {
        state: "ready",
        runtime: "docker",
        model: MODEL,
        revision: REV_A,
        source_revision: REV_A,
        s3_uri: URI_A,
        loaded_root: URI_A,
        served_model_name: MODEL,
        vllm_version: "0.34.0",
        streamer_version: "0.17.3",
      };
      return json(route, serving, 202);
    }
    if (path === "/serving" && method === "GET") return json(route, serving);
    if (path === "/serving/logs") return json(route, { session_id: null, lines: [] });
    if (path === "/serving/completions") {
      return json(route, {
        served_model_name: MODEL,
        loaded_root: URI_A,
        model: MODEL,
        revision: REV_A,
        source_revision: REV_A,
        text: "Object storage keeps data as objects in buckets.",
        finish_reason: "stop",
        prompt_tokens: 12,
        completion_tokens: 10,
        latency_ms: 640,
      });
    }
    return json(route, []);
  });
}

test.describe("Model revisions", () => {
  test.beforeEach(async ({ page }) => {
    await mockApi(page);
  });

  test("lists published revisions", async ({ page }) => {
    await page.goto("/revisions");
    await expect(page.getByRole("heading", { name: "Model Revisions" })).toBeVisible();
    await expect(page.getByRole("link", { name: REV_A.slice(0, 7) })).toBeVisible();
    await expect(page.getByText("Complete")).toBeVisible();
  });

  test("publish form validates the commit before calling the API", async ({ page }) => {
    await page.goto("/revisions");
    await page.getByRole("button", { name: "Publish revision" }).click();
    await page.getByPlaceholder("HuggingFaceTB/SmolLM2-135M-Instruct").fill(revisionA.repo_id);
    await page.getByPlaceholder("a 40-character commit").fill("main");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Use a full 40-character commit hash")).toBeVisible();
  });

  test("serve a revision and prompt it", async ({ page }) => {
    await page.goto("/serving");
    await page.getByRole("button", { name: "Start serving" }).click();
    await expect(page.getByText(URI_A).first()).toBeVisible();
    await page.getByPlaceholder("Explain object storage in one sentence.").fill("What is B2?");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Object storage keeps data as objects in buckets.")).toBeVisible();
    await expect(page.getByText(`${MODEL}@${REV_A.slice(0, 7)}`).first()).toBeVisible();
  });

  test("navigates to the bucket explorer and library", async ({ page }) => {
    await page.goto("/files");
    await expect(page).toHaveURL(/files/);
    await page.goto("/library");
    await expect(page.getByRole("heading", { name: "Library" })).toBeVisible();
  });
});
