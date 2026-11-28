"""In-process background publish jobs (one worker thread per job).

Jobs live in memory only: a restarted API forgets them, but the result is on
B2 either way (a manifest exists, or the prefix reads "incomplete").
"""

import logging
import threading
import uuid
from datetime import UTC, datetime

from app.service import publish
from app.types import PublishJob, PublishRequest

logger = logging.getLogger(__name__)

_jobs: dict[str, PublishJob] = {}
_lock = threading.Lock()
_MAX_JOBS = 100


class JobNotFoundError(LookupError):
    pass


def _update(job_id: str, **fields) -> None:
    with _lock:
        job = _jobs[job_id]
        _jobs[job_id] = job.model_copy(update=fields)


def submit(req: PublishRequest, run_inline: bool = False) -> PublishJob:
    """Validate synchronously (422/409 before 202), then publish in a thread."""
    inspection, model = publish.check_publishable(req)
    job = PublishJob(
        job_id=uuid.uuid4().hex[:12],
        model=model,
        revision=inspection.revision,
        state="queued",
        files_done=0,
        files_total=sum(1 for f in inspection.files if f.included),
        bytes_done=0,
        bytes_total=sum(f.size_bytes for f in inspection.files if f.included),
        started_at=datetime.now(UTC),
    )
    with _lock:
        if len(_jobs) >= _MAX_JOBS:
            oldest = min(_jobs.values(), key=lambda j: j.started_at)
            _jobs.pop(oldest.job_id, None)
        _jobs[job.job_id] = job

    def run() -> None:
        try:
            publish.publish(inspection, model, progress=lambda **f: _update(job.job_id, **f))
            _update(job.job_id, state="succeeded", finished_at=datetime.now(UTC))
        except Exception as e:  # surfaced on the job, never swallowed
            logger.warning("Publish job %s failed: %s", job.job_id, e)
            _update(job.job_id, state="failed", error=str(e)[:500], finished_at=datetime.now(UTC))

    if run_inline:
        run()
    else:
        threading.Thread(target=run, name=f"publish-{job.job_id}", daemon=True).start()
    return get(job.job_id)


def get(job_id: str) -> PublishJob:
    with _lock:
        job = _jobs.get(job_id)
    if job is None:
        raise JobNotFoundError(job_id)
    return job


def list_jobs() -> list[PublishJob]:
    """Every job this process remembers, newest first (running ones included)."""
    with _lock:
        jobs = list(_jobs.values())
    return sorted(jobs, key=lambda j: j.started_at, reverse=True)


def _reset() -> None:
    with _lock:
        _jobs.clear()
