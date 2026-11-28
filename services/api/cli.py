"""Command-line driver over the same service layer as the API.

    python cli.py select                       # show and re-check the pinned fixtures
    python cli.py publish --fixture a          # or --repo ... --revision ... [--model] [--force]
    python cli.py serve --fixture a            # start vLLM from the B2 prefix and wait until ready
    python cli.py prompt "Explain object storage in one sentence."
    python cli.py switch --fixture b           # stop + restart on another revision
    python cli.py verify --fixture a           # re-read every file and compare sha256
    python cli.py status | logs | stop
    python cli.py demo                         # publish A, serve, prompt, stop
    python cli.py trial                        # the compatibility trial (cli_trial.py)

Output is JSON on stdout so `make` targets and scripts can parse it.
"""

import argparse
import json
import sys
from pathlib import Path

from dotenv import load_dotenv

API_ROOT = Path(__file__).resolve().parent
REPO_ROOT = API_ROOT.parents[1]
load_dotenv(REPO_ROOT / ".env")

import yaml  # noqa: E402

from app.service import library, publish_jobs, revisions  # noqa: E402
from app.service.prompt import send_prompt  # noqa: E402
from app.service.publish import ManifestExistsError  # noqa: E402
from app.service.serving import manager  # noqa: E402
from app.types import PromptRequest, PublishRequest  # noqa: E402

FIXTURES = REPO_ROOT / "fixtures" / "models.yaml"


def emit(data) -> None:
    if hasattr(data, "model_dump"):
        data = data.model_dump(mode="json")
    sys.stdout.write(json.dumps(data, indent=2, default=str) + "\n")
    sys.stdout.flush()


def load_fixtures() -> dict:
    return yaml.safe_load(FIXTURES.read_text())


def resolve_target(args) -> tuple[str, str, str]:
    """(repo_id, model, revision) from --fixture or explicit flags."""
    fx = load_fixtures()
    if getattr(args, "fixture", None):
        rev = fx["revisions"][args.fixture]["commit"]
        return fx["repo_id"], fx["model"], rev
    if not args.revision:
        sys.exit("pass --fixture a|b or --revision <40-hex commit>")
    model = args.model or fx["model"]
    return getattr(args, "repo", None) or fx["repo_id"], model, args.revision


def cmd_select(_args) -> int:
    from app.service.publish import inspect_source

    fx = load_fixtures()
    out = {"repo_id": fx["repo_id"], "model": fx["model"], "revisions": {}}
    for name, rev in fx["revisions"].items():
        insp = inspect_source(fx["repo_id"], rev["commit"])
        out["revisions"][name] = {
            "commit": insp.revision,
            "license": insp.license,
            "publishable": insp.publishable,
            "reasons": insp.reasons,
            "included": [f.path for f in insp.files if f.included],
        }
    emit(out)
    return 0 if all(r["publishable"] for r in out["revisions"].values()) else 1


def publish_one(repo_id: str, model: str, revision: str, force: bool) -> dict:
    req = PublishRequest(repo_id=repo_id, revision=revision, model=model, force=force)
    try:
        job = publish_jobs.submit(req, run_inline=True)
    except ManifestExistsError as e:
        return {"model": model, "revision": revision, "state": "exists", "detail": str(e)}
    return job.model_dump(mode="json")


def cmd_publish(args) -> int:
    targets = []
    if args.fixture == "all":
        fx = load_fixtures()
        targets = [(fx["repo_id"], fx["model"], r["commit"]) for r in fx["revisions"].values()]
    else:
        targets = [resolve_target(args)]
    results = [publish_one(*t, force=args.force) for t in targets]
    emit(results if len(results) > 1 else results[0])
    return 0 if all(r["state"] in ("succeeded", "exists") for r in results) else 1


def cmd_serve(args) -> int:
    _, model, revision = resolve_target(args)
    status = manager().start(model, revision, wait=True)
    emit(status)
    return 0 if status.state == "ready" else 1


def cmd_prompt(args) -> int:
    result = send_prompt(
        PromptRequest(prompt=args.text, max_tokens=args.max_tokens, temperature=args.temperature)
    )
    emit(result)
    return 0 if result.text.strip() else 1


def cmd_verify(args) -> int:
    _, model, revision = resolve_target(args)
    result = revisions.verify_revision(model, revision)
    emit(result)
    return 0 if result.match else 1


def cmd_status(_args) -> int:
    emit(manager().status())
    return 0


def cmd_logs(args) -> int:
    session_id, lines = manager().logs(args.tail)
    emit({"session_id": session_id, "lines": lines})
    return 0


def cmd_stop(_args) -> int:
    emit(manager().stop())
    return 0


def cmd_list(_args) -> int:
    emit([r.model_dump(mode="json") for r in library.list_revisions(served=manager().served())])
    return 0


def cmd_demo(args) -> int:
    fx = load_fixtures()
    rev = fx["revisions"]["a"]["commit"]
    pub = publish_one(fx["repo_id"], fx["model"], rev, force=False)
    emit({"step": "publish", **pub})
    status = manager().start(fx["model"], rev, wait=True)
    emit({"step": "serve", **status.model_dump(mode="json")})
    if status.state != "ready":
        manager().stop()
        return 1
    try:
        result = send_prompt(PromptRequest(prompt=args.prompt, max_tokens=64))
        emit({"step": "prompt", "prompt": args.prompt, **result.model_dump(mode="json")})
    finally:
        manager().stop()
        emit({"step": "stop", "state": "stopped"})
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="cli.py", description=__doc__.split("\n\n")[0])
    sub = parser.add_subparsers(dest="cmd", required=True)

    def target(p, allow_all: bool = False) -> None:
        p.add_argument("--fixture", choices=["a", "b", "all"] if allow_all else ["a", "b"])
        p.add_argument("--repo")
        p.add_argument("--model")
        p.add_argument("--revision")

    sub.add_parser("select").set_defaults(func=cmd_select)
    p = sub.add_parser("publish")
    target(p, allow_all=True)
    p.add_argument("--force", action="store_true")
    p.set_defaults(func=cmd_publish)
    for name in ("serve", "switch"):
        p = sub.add_parser(name)
        target(p)
        p.set_defaults(func=cmd_serve)
    p = sub.add_parser("prompt")
    p.add_argument("text")
    p.add_argument("--max-tokens", type=int, default=64, choices=[16, 32, 64, 128])
    p.add_argument("--temperature", type=float, default=0.0, choices=[0.0, 0.7])
    p.set_defaults(func=cmd_prompt)
    p = sub.add_parser("verify")
    target(p)
    p.set_defaults(func=cmd_verify)
    p = sub.add_parser("logs")
    p.add_argument("--tail", type=int, default=200)
    p.set_defaults(func=cmd_logs)
    sub.add_parser("status").set_defaults(func=cmd_status)
    sub.add_parser("stop").set_defaults(func=cmd_stop)
    sub.add_parser("list").set_defaults(func=cmd_list)
    p = sub.add_parser("demo")
    p.add_argument("--prompt", default="Explain object storage in one sentence.")
    p.set_defaults(func=cmd_demo)
    p = sub.add_parser("trial")
    p.add_argument("--skip-ua-probe", action="store_true")
    p.set_defaults(func=lambda a: __import__("cli_trial").run_trial(a))

    args = parser.parse_args(argv)
    return int(args.func(args) or 0)


if __name__ == "__main__":
    sys.exit(main())
