#!/usr/bin/env python3
"""Pull release approvals from GitHub and deploy through the host's trusted script."""

import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


REPO = "haitao5867gg-cpu/aisubscr"
REPO_ID = 1450876894
STATE = Path("/var/lib/aisubscr-cd")
MIRROR = STATE / "repository.git"
DEPLOY = Path(__file__).with_name("deploy.sh")
SHA = re.compile(r"[0-9a-f]{40}")
HEALTH_URLS = {
    "staging": "http://127.0.0.1:3001/api/health",
    "production": "http://127.0.0.1:3000/api/health",
}


class ReleaseError(Exception):
    pass


def github(path, **query):
    url = f"https://api.github.com/repos/{REPO}/{path}"
    if query:
        url += "?" + urlencode(query)
    request = Request(url, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": "aisubscr-cd",
    })
    with urlopen(request, timeout=12) as response:
        return json.load(response)


def health(environment):
    try:
        with urlopen(HEALTH_URLS[environment], timeout=5) as response:
            result = json.load(response)
    except (OSError, ValueError):
        return None
    commit = result.get("commit") or ""
    if (
        result.get("ok") is True
        and result.get("db") is True
        and result.get("environment", "production") == environment
        and SHA.fullmatch(commit)
    ):
        return commit
    return None


def run_id(run):
    return int(run["id"]), int(run["run_attempt"])


def valid_run(run, workflow, branch, event):
    return (
        (run.get("head_repository") or {}).get("id") == REPO_ID
        and run.get("path", "").split("@", 1)[0] == f".github/workflows/{workflow}"
        and run.get("head_branch") == branch
        and run.get("event") == event
        and SHA.fullmatch(run.get("head_sha") or "") is not None
    )


def job_succeeded(run, name):
    run_number, attempt = run_id(run)
    jobs = github(f"actions/runs/{run_number}/attempts/{attempt}/jobs")["jobs"]
    return any(job["name"] == name and job["conclusion"] == "success" for job in jobs)


def reviewer_approved(run):
    reviews = github(f"actions/runs/{run_id(run)[0]}/approvals")
    return bool(reviews) and reviews[0]["state"] == "approved" and any(
        environment["name"] == "production"
        for environment in reviews[0]["environments"]
    )


def production_request(run):
    match = re.fullmatch(r"Production (deploy|rollback|verify) ([0-9a-f]{40})", run.get("display_title", ""))
    if not match:
        return None
    operation, target = match.groups()
    if operation == "deploy" and target != run["head_sha"]:
        return None
    return operation, target


def read_record(environment):
    path = STATE / f"{environment}.json"
    return json.loads(path.read_text()) if path.is_file() else {}


def record(environment, run, target, status, operation):
    path = STATE / f"{environment}.json"
    pending = path.with_suffix(".tmp")
    pending.write_text(json.dumps({
        "run": run_id(run), "target": target, "status": status, "operation": operation,
    }) + "\n")
    pending.replace(path)


def consumed(environment, run):
    return run_id(run) <= tuple(read_record(environment).get("run", (0, 0)))


def fetch(branch):
    if not MIRROR.exists():
        subprocess.run(["git", "init", "--bare", "--quiet", MIRROR], check=True)
    remote_ref = f"refs/remotes/origin/{branch}"
    subprocess.run([
        "git", "-C", MIRROR, "fetch", "--quiet", "--no-tags",
        f"https://github.com/{REPO}.git", f"refs/heads/{branch}:{remote_ref}",
    ], check=True, timeout=60)
    return git_revision(remote_ref)


def git_revision(revision):
    return subprocess.check_output(
        ["git", "-C", MIRROR, "rev-parse", "--verify", revision], text=True,
    ).strip()


def backup(environment):
    subprocess.run(["systemctl", "start", f"aisubscr-backup@{environment}.service"], check=True)
    subprocess.run([
        "/usr/bin/python3", str(DEPLOY.with_name("recovery.py")), "status",
        "--environment", environment, "--max-age-hours", "1",
    ], check=True)


def deploy(environment, operation, target):
    if health(environment) == target:
        return
    args = ["bash", DEPLOY, "--environment", environment, "--repo", MIRROR, "--no-fetch"]
    if operation == "rollback":
        args += ["--rollback", "--expect-rollback", target]
    else:
        if shutil.disk_usage("/opt").free < 3 * 1024 ** 3:
            raise ReleaseError("Less than 3 GiB available for the new release")
        args += ["--ref", target]
    backup(environment)
    subprocess.run(args, check=True, env={**os.environ, "KEEP_RELEASES": "0"})
    if health(environment) != target:
        raise ReleaseError(f"{environment} did not serve {target}")


def execute(environment, run, operation, target):
    record(environment, run, target, "started", operation)
    print(f"{environment} {operation} {target} from Actions run {run_id(run)[0]}", flush=True)
    try:
        if operation == "verify":
            if health(environment) != target:
                raise ReleaseError("The requested production commit is not healthy")
        else:
            if environment == "production" and operation == "deploy":
                require_staging_match(target)
            deploy(environment, operation, target)
    except (ReleaseError, OSError, subprocess.SubprocessError):
        record(environment, run, target, "failed", operation)
        raise
    record(environment, run, target, "success", operation)
    print(f"{environment} verified at {target}", flush=True)


def require_staging_match(target):
    if fetch("main") != target:
        raise ReleaseError("Approved commit is no longer the tip of main")
    fetch("staging")
    staged = health("staging")
    receipt = read_record("staging")
    if receipt.get("status") != "success" or not staged or receipt.get("target") != staged:
        raise ReleaseError("A successful deployment of the running staging revision is required")
    if git_revision(f"{staged}^{{tree}}") != git_revision(f"{target}^{{tree}}"):
        raise ReleaseError("The approved main revision differs from the running staging tree")


def poll_production():
    workflow = "production-release.yml"
    runs = github(f"actions/workflows/{workflow}/runs", branch="main", event="workflow_dispatch", per_page=8)
    for run in runs["workflow_runs"]:
        if not valid_run(run, workflow, "main", "workflow_dispatch") or consumed("production", run):
            continue
        request = production_request(run)
        if not request:
            continue
        operation, target = request
        if run["status"] == "completed" and (
            operation != "verify" or run["conclusion"] != "success"
        ):
            continue
        if run["status"] not in {"in_progress", "completed"}:
            continue
        if not job_succeeded(run, "Authorize production") or not reviewer_approved(run):
            continue
        execute("production", run, operation, target)
        return


def poll_staging():
    workflow = "ci.yml"
    runs = github(f"actions/workflows/{workflow}/runs", branch="staging", event="push", per_page=1)
    if not runs["workflow_runs"]:
        return
    run = runs["workflow_runs"][0]
    if not valid_run(run, workflow, "staging", "push") or consumed("staging", run):
        return
    if run["status"] not in {"in_progress", "completed"} or run["conclusion"] == "cancelled":
        return
    if not job_succeeded(run, "test"):
        return
    target = run["head_sha"]
    if fetch("staging") == target:
        execute("staging", run, "deploy", target)


if __name__ == "__main__":
    # One timer serializes staging and production, including migrations and backups.
    errors = []
    for environment, poll in (("production", poll_production), ("staging", poll_staging)):
        try:
            poll()
        except (ReleaseError, HTTPError, URLError, OSError, ValueError, subprocess.SubprocessError) as error:
            errors.append(f"{environment}: {error}")
    if errors:
        raise SystemExit("CD cycle failed: " + "; ".join(errors))
