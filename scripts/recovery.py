#!/usr/bin/env python3
"""Take an encrypted SQLite and uploads snapshot, or restore into a new directory."""

import argparse
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from filecmp import cmp
import fcntl
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import sqlite3
import stat
import subprocess
import sys
import tarfile
import tempfile
from urllib.error import HTTPError
from urllib.request import urlopen
from uuid import uuid4


DATABASES = {"production": "production.db", "staging": "staging.db"}
PREFIXES = {"production": "aisubscr", "staging": "aisubscr-staging"}
SHA = re.compile(r"[0-9a-f]{40}")
REPOSITORY = re.compile(r"[a-zA-Z0-9_.-]+/[a-zA-Z0-9_.-]+")
SNAPSHOT = re.compile(r"aisubscr-(production|staging)-(\d{8}T\d{6}Z)-[a-f0-9]{8}\.tar\.gz\.age")
PUBLICATION_RECEIPT = "last-published.json"
AGE_HEADER = b"age-encryption.org/v1\n"
MAX_RELEASE_ASSET = 2 * 1024**3
MAX_GIT_ASSET = 100 * 1024**2


class RecoveryError(Exception):
    pass


@contextmanager
def file_lock(path, mode):
    if path is None:
        yield
        return
    with path.open("a") as lock:
        fcntl.flock(lock, mode)
        yield


def open_read_only(database):
    return sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True, timeout=15)


def check_database(database):
    with closing(open_read_only(database)) as connection:
        if connection.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise RecoveryError("SQLite integrity check failed")


def read_commit(shared):
    stamp = shared / "release.env"
    if stamp.is_symlink() or not stamp.is_file():
        raise RecoveryError("Release metadata is missing or is a symlink")
    for line in stamp.read_text().splitlines():
        if line.startswith("GIT_COMMIT=") and SHA.fullmatch(line[11:]):
            return line[11:]
    raise RecoveryError("Release metadata must contain the deployed commit")


def regular_member(member):
    if member.isdir() or member.type in (tarfile.REGTYPE, tarfile.AREGTYPE):
        return member
    raise RecoveryError("Uploads and backups must only contain directories and regular files")


def encrypt(staged, uploads, recipients, output):
    with output.open("xb") as encrypted:
        with subprocess.Popen(["age", "-R", str(recipients)], stdin=subprocess.PIPE, stdout=encrypted) as age:
            try:
                with tarfile.open(fileobj=age.stdin, mode="w|gz") as archive:
                    archive.add(staged / "manifest.json", arcname="manifest.json")
                    archive.add(staged / "database.sqlite3", arcname="database.sqlite3")
                    archive.add(uploads, arcname="uploads", filter=regular_member)
            finally:
                age.stdin.close()
            if age.wait() != 0:
                raise RecoveryError("Backup encryption failed")


def create_snapshot(environment, shared, output, recipients, lock):
    database = shared / DATABASES[environment]
    uploads = shared / "uploads"
    if shared.is_symlink() or database.is_symlink() or uploads.is_symlink():
        raise RecoveryError("Shared data paths must not be symlinks")
    if not database.is_file() or not uploads.is_dir() or not recipients.is_file():
        raise RecoveryError("The source database, uploads or age recipients file is missing")

    now = datetime.now(timezone.utc)
    name = "aisubscr-{}-{}-{}.tar.gz.age".format(
        environment, now.strftime("%Y%m%dT%H%M%SZ"), uuid4().hex[:8]
    )
    output.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".snapshot-", dir=output) as directory:
        staged = Path(directory)
        encrypted = staged / name
        with file_lock(lock, fcntl.LOCK_SH):
            manifest = {
                "format": 1,
                "environment": environment,
                "created_at": now.isoformat(),
                "commit": read_commit(shared),
            }
            (staged / "manifest.json").write_text(json.dumps(manifest) + "\n")
            copy = staged / "database.sqlite3"
            with closing(open_read_only(database)) as source, closing(sqlite3.connect(copy)) as target:
                source.backup(target)
                target.execute("PRAGMA journal_mode=DELETE").fetchone()
            check_database(copy)
            encrypt(staged, uploads, recipients, encrypted)
        final = output / name
        os.link(encrypted, final)
    return final


def github(*args, check=True):
    return subprocess.run(
        ["gh", *args],
        env={**os.environ, "GH_HOST": "github.com", "GH_PROMPT_DISABLED": "1"},
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, check=check,
    )


def check_archive(path):
    if not SNAPSHOT.fullmatch(path.name) or not stat.S_ISREG(path.lstat().st_mode):
        raise RecoveryError("Choose an AISubScr encrypted backup archive")
    with path.open("rb") as archive:
        if archive.read(len(AGE_HEADER)) != AGE_HEADER:
            raise RecoveryError("Backup file is not age encrypted")


def require_backup_repo(repo):
    if not repo or not REPOSITORY.fullmatch(repo) or repo.lower() == "haitao5867gg-cpu/aisubscr":
        raise RecoveryError("Use the dedicated private backup repository")


def upload_snapshot(archive, repo):
    require_backup_repo(repo)
    check_archive(archive)
    size = archive.stat().st_size
    if size >= MAX_RELEASE_ASSET:
        raise RecoveryError("Backup exceeds the GitHub release asset limit")
    visibility = github("repo", "view", repo, "--json", "visibility", "--jq", ".visibility").stdout.strip()
    if visibility != "PRIVATE":
        raise RecoveryError("GitHub backup repository must be private")

    tag = archive.name[:-len(".tar.gz.age")]
    created = github(
        "release", "create", tag, str(archive.resolve()), "--repo", repo,
        "--title", tag, "--notes", "Encrypted AISubScr recovery snapshot.", "--latest=false", check=False,
    )
    # A completed upload may already exist after a network interruption or a previous run.
    result = github("release", "view", tag, "--repo", repo, "--json", "assets,isDraft,url", check=False)
    if result.returncode:
        if created.returncode:
            raise RecoveryError("GitHub upload failed. Check the backup repository and its write credential")
        raise RecoveryError("GitHub created the release, but verification failed")
    release = json.loads(result.stdout)
    for asset in release["assets"]:
        if asset["name"] != archive.name or asset["size"] != size:
            continue
        with archive.open("rb") as stream:
            digest = hashlib.sha256()
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        expected = "sha256:" + digest.hexdigest()
        # GitHub releases created before asset digests were introduced may not have one.
        if asset.get("digest") and asset["digest"] != expected:
            raise RecoveryError("GitHub release asset checksum does not match")
        if not release["isDraft"]:
            print(release["url"])
            return
    raise RecoveryError("GitHub release does not contain the completed encrypted snapshot")


def git_publish_snapshot(archive, repo, checkout):
    require_backup_repo(repo)
    check_archive(archive)
    if archive.stat().st_size >= MAX_GIT_ASSET:
        raise RecoveryError("Backup exceeds the GitHub file limit. Upload it as a release asset")

    # The public API must deny access and the deploy key must grant access
    # to the same repository before uploading its encrypted artifacts.
    try:
        with urlopen(f"https://api.github.com/repos/{repo}", timeout=15):
            raise RecoveryError("GitHub backup repository must be private")
    except HTTPError as error:
        if error.code != 404:
            raise RecoveryError("Could not verify backup repository visibility") from error

    branch = f"snapshots-{SNAPSHOT.fullmatch(archive.name).group(1)}"

    def git(*args, check=True):
        return subprocess.run(
            ["git", "-C", str(checkout), *args], check=check, capture_output=True, text=True,
            env={**os.environ, "GIT_TERMINAL_PROMPT": "0"},
        )

    with file_lock(checkout / ".git" / "aisubscr-backup.lock", fcntl.LOCK_EX):
        if git("remote", "get-url", "origin").stdout.strip() != f"git@github.com:{repo}.git":
            raise RecoveryError("Backup checkout points to a different repository")
        if git("branch", "--show-current").stdout.strip() != branch:
            raise RecoveryError("Backup checkout points to a different environment")
        git("fetch", "origin", branch)
        git("merge", "--ff-only", "FETCH_HEAD")

        snapshots = checkout / "snapshots"
        if snapshots.is_symlink():
            raise RecoveryError("Backup checkout contains a symlink at the snapshot directory")
        snapshots.mkdir(exist_ok=True)
        copy = snapshots / archive.name
        if copy.is_symlink():
            raise RecoveryError("Refusing to replace a link in the backup checkout")
        if copy.exists():
            if not cmp(copy, archive, shallow=False):
                raise RecoveryError("An encrypted snapshot with the same name already exists")
        else:
            with archive.open("rb") as source, copy.open("xb") as dest:
                shutil.copyfileobj(source, dest)
        relative = str(copy.relative_to(checkout))
        git("add", "--", relative)
        if git("diff", "--cached", "--quiet", "--", relative, check=False).returncode == 1:
            git("commit", "--only", "-m", f"Save {archive.name}", "--", relative)
        git("push", "origin", f"HEAD:refs/heads/{branch}")
    print(f"https://github.com/{repo}/blob/{branch}/{relative}")


def write_publication_receipt(archive):
    match = SNAPSHOT.fullmatch(archive.name)
    if not match:
        raise RecoveryError("Unknown snapshot filename")
    timestamp = match.group(2)
    receipt = archive.parent / PUBLICATION_RECEIPT
    with file_lock(archive.parent / ".publication.lock", fcntl.LOCK_EX):
        if receipt.is_symlink():
            raise RecoveryError("Backup receipt must be a regular file")
        if receipt.is_file():
            previous = json.loads(receipt.read_text())
            if previous.get("snapshot_at", "") > timestamp:
                return
        state = {"environment": match.group(1), "archive": archive.name, "snapshot_at": timestamp}
        with tempfile.TemporaryDirectory(prefix=".receipt-", dir=archive.parent) as directory:
            pending = Path(directory) / PUBLICATION_RECEIPT
            pending.write_text(json.dumps(state) + "\n")
            pending.replace(receipt)


def backup_status(output, environment, max_age_hours):
    receipt = output / PUBLICATION_RECEIPT
    if not receipt.is_file() or receipt.is_symlink():
        raise RecoveryError("No successful remote backup publication has been recorded")
    state = json.loads(receipt.read_text())
    match = SNAPSHOT.fullmatch(state.get("archive", ""))
    if not match or match.group(1) != environment or match.group(2) != state.get("snapshot_at"):
        raise RecoveryError("Backup receipt does not match this environment")
    captured = datetime.strptime(match.group(2), "%Y%m%dT%H%M%SZ").replace(tzinfo=timezone.utc)
    age = (datetime.now(timezone.utc) - captured).total_seconds() / 3600
    if age < 0 or age > max_age_hours:
        raise RecoveryError(f"The latest remotely published {environment} snapshot is outside the freshness window")
    return {**state, "age_hours": round(age, 2)}


def publish(archive, repo, checkout):
    if checkout is None:
        upload_snapshot(archive, repo)
    else:
        git_publish_snapshot(archive, repo, checkout)
    write_publication_receipt(archive)


def unpack(source, output):
    names = set()
    with tarfile.open(source, "r:gz") as archive:
        for member in archive:
            path = PurePosixPath(member.name)
            if not path.parts or path.is_absolute() or ".." in path.parts or path in names:
                raise RecoveryError("Backup contains an invalid or duplicate path")
            if path.parts[0] != "uploads" and path not in (
                PurePosixPath("database.sqlite3"), PurePosixPath("manifest.json"),
            ):
                raise RecoveryError("Backup contains an unexpected member")
            names.add(path)
            regular_member(member)
            target = output.joinpath(*path.parts)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                with archive.extractfile(member) as data, target.open("xb") as file:
                    shutil.copyfileobj(data, file)


def restore_snapshot(archive, identity, environment, dest):
    check_archive(archive)
    if dest.exists() or dest.is_symlink():
        raise RecoveryError("Restore destination already exists. Choose a new directory")
    with tempfile.TemporaryDirectory(prefix=".restore-", dir=dest.parent) as directory:
        staged = Path(directory)
        compressed = staged / "snapshot.tar.gz"
        subprocess.run(
            ["age", "--decrypt", "-i", str(identity), "-o", str(compressed), str(archive)],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=True,
        )
        content = staged / "content"
        content.mkdir()
        unpack(compressed, content)
        manifest_path = content / "manifest.json"
        sqlite_path = content / "database.sqlite3"
        uploads_path = content / "uploads"
        if not manifest_path.is_file() or not sqlite_path.is_file() or not uploads_path.is_dir():
            raise RecoveryError("Snapshot is missing the database, uploads or manifest")
        manifest = json.loads(manifest_path.read_text())
        if not isinstance(manifest, dict) or manifest.get("format") != 1 or manifest.get("environment") != environment:
            raise RecoveryError("Snapshot does not match the requested environment")
        commit = manifest.get("commit")
        if not isinstance(commit, str) or not SHA.fullmatch(commit):
            raise RecoveryError("Snapshot does not identify a valid release commit")
        check_database(sqlite_path)

        # Reserve a new destination only after authenticated extraction and validation.
        dest.mkdir(mode=0o700)
        sqlite_path.rename(dest / DATABASES[environment])
        uploads_path.rename(dest / "uploads")
        manifest_path.rename(dest / "manifest.json")
    print(f"Restored {environment} snapshot for commit {commit} into {dest}")


def shared_args(parser):
    parser.add_argument("--environment", choices=DATABASES, required=True)


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    backup = commands.add_parser("backup")
    shared_args(backup)
    backup.add_argument("--shared-dir", type=Path)
    backup.add_argument("--output-dir", type=Path)
    backup.add_argument("--recipients", type=Path)
    backup.add_argument("--github-repo", default=os.getenv("AISUBSCR_BACKUP_REPO"))
    backup.add_argument("--git-checkout", type=Path,
                        default=os.getenv("AISUBSCR_BACKUP_GIT_CHECKOUT"))
    upload = commands.add_parser("upload")
    upload.add_argument("--github-repo", required=True)
    upload.add_argument("--git-checkout", type=Path)
    upload.add_argument("archive", type=Path)
    status = commands.add_parser("status")
    shared_args(status)
    status.add_argument("--output-dir", type=Path)
    status.add_argument("--max-age-hours", type=int, default=26, choices=range(1, 169), metavar="HOURS")
    restore = commands.add_parser("restore")
    shared_args(restore)
    restore.add_argument("--identity", required=True, type=Path)
    restore.add_argument("--destination", required=True, type=Path)
    restore.add_argument("archive", type=Path)
    args = parser.parse_args()

    try:
        if args.command == "backup":
            prefix = PREFIXES[args.environment]
            shared = args.shared_dir or Path(f"/opt/{prefix}-shared")
            output = args.output_dir or Path("/var/backups/aisubscr") / args.environment
            lock = None if args.shared_dir else Path(f"/opt/{prefix}-releases/.deploy.lock")
            recipients = args.recipients or Path(f"/etc/aisubscr/backup-{args.environment}.recipients")
            snapshot = create_snapshot(args.environment, shared, output, recipients, lock)
            print(snapshot, flush=True)
            if args.github_repo or args.git_checkout:
                publish(snapshot, args.github_repo, args.git_checkout)
        elif args.command == "upload":
            publish(args.archive, args.github_repo, args.git_checkout)
        elif args.command == "status":
            output = args.output_dir or Path("/var/backups/aisubscr") / args.environment
            print(json.dumps(backup_status(output, args.environment, args.max_age_hours)))
        else:
            restore_snapshot(args.archive, args.identity, args.environment, args.destination)
    except RecoveryError as error:
        print(f"recovery: {error}", file=sys.stderr)
        return 1
    except subprocess.CalledProcessError:
        print("recovery: an encryption or GitHub command failed. Check the identity, repository access and connectivity.", file=sys.stderr)
        return 1
    except (OSError, ValueError, sqlite3.Error, tarfile.TarError):
        print("recovery: could not read, write or validate the snapshot. Check paths and permissions.", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
