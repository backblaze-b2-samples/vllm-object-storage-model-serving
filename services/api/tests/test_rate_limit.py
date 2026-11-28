"""Tests for per-IP fixed-window rate limiting."""

import pytest

from app.config import settings


@pytest.mark.asyncio
async def test_read_requests_are_rate_limited(client, monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_per_minute", 3)

    # /health is a read-tier GET; the 4th within the window is rejected.
    statuses = [(await client.get("/health")).status_code for _ in range(4)]
    assert statuses == [200, 200, 200, 429]


@pytest.mark.asyncio
async def test_rate_limited_response_shape(client, monkeypatch):
    monkeypatch.setattr(settings, "rate_limit_per_minute", 1)

    await client.get("/health")
    resp = await client.get("/health")

    assert resp.status_code == 429
    assert "Retry-After" in resp.headers
    assert resp.json()["detail"]


@pytest.mark.asyncio
async def test_write_tier_has_separate_budget(client, monkeypatch):
    # Reads exhausted, but a DELETE draws from the (separate) write budget.
    from app.service import files as files_service

    monkeypatch.setattr(settings, "rate_limit_per_minute", 1)
    monkeypatch.setattr(settings, "rate_limit_write_per_minute", 5)
    monkeypatch.setattr(files_service, "delete_file", lambda key: None)

    await client.get("/health")
    assert (await client.get("/health")).status_code == 429  # read budget spent

    # Delete uses the (still-unspent) write tier, so it is not throttled.
    resp = await client.delete("/files-by-key", params={"key": "uploads/x.txt"})
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_status_polls_have_their_own_budget(client, monkeypatch):
    # The UI polls publish-job progress and the serving status every 1-3s; those
    # in-process reads must not spend the B2-backed read budget, nor be cut off
    # by it.
    monkeypatch.setattr(settings, "rate_limit_per_minute", 1)
    monkeypatch.setattr(settings, "rate_limit_status_per_minute", 3)

    await client.get("/health")
    assert (await client.get("/health")).status_code == 429  # read budget spent

    statuses = [(await client.get("/publish-jobs")).status_code for _ in range(2)]
    statuses.append((await client.get("/serving")).status_code)
    assert statuses == [200, 200, 200]
    assert (await client.get("/serving")).status_code == 429  # status budget spent


def test_only_status_gets_are_in_the_status_tier():
    from starlette.requests import Request

    from app.runtime.ratelimit import _tier_and_limit

    def tier(method: str, path: str) -> str:
        scope = {"type": "http", "method": method, "path": path, "headers": [], "query_string": b""}
        return _tier_and_limit(Request(scope))[0]

    assert tier("GET", "/serving") == "status"
    assert tier("GET", "/serving/logs") == "status"
    assert tier("GET", "/publish-jobs") == "status"
    assert tier("GET", "/publish-jobs/abc123") == "status"
    assert tier("POST", "/serving") == "write"
    assert tier("DELETE", "/serving") == "write"
    assert tier("GET", "/revisions") == "read"
    assert tier("GET", "/health") == "read"
    assert tier("GET", "/serving-other") == "read"
