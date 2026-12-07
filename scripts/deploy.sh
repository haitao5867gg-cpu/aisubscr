#!/usr/bin/env bash
# Zero-downtime release for aisubscr.
#
# Builds a fresh directory under /opt/aisubscr-releases/<sha> while the current
# process keeps serving, then points /opt/aisubscr-current at it and restarts.
# Shared .env, the SQLite database, and public uploads are symlinks.
#
# The service is stopped only when `prisma migrate deploy` has work to do.
# /api/health must report the new commit or the previous symlink is restored.
#
# This script never runs npm run db:seed, npm run db:setup, prisma db seed,
# prisma db push, or prisma migrate reset. It never deletes the shared uploads
# directory or the database file.
#
# Root's umask is 0077. Without `umask 022` the new tree is mode 0700/0600.
# After the build, the release is chowned to the service user so Next can
# write .next/cache. Symlinks to shared data are not followed.
#
# After a healthy switch, keep the current release and three earlier releases
# by default. The rollback target counts toward that history.
#
# --rollback points the symlink at the previous release, restarts, and checks
# /api/health. It does not build, migrate, seed, or delete uploads.
#
# See docs/DEPLOY.md.
set -euo pipefail
umask 022

RELEASES_DIR="${RELEASES_DIR:-/opt/aisubscr-releases}"
CURRENT_LINK="${CURRENT_LINK:-/opt/aisubscr-current}"
SHARED_DIR="${SHARED_DIR:-/opt/aisubscr-shared}"
SERVICE="${SERVICE:-aisubscr.service}"
SERVICE_USER="${SERVICE_USER:-aisubscr}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/health}"
ENV_FILE="${ENV_FILE:-$SHARED_DIR/.env}"
DB_FILE="${DB_FILE:-$SHARED_DIR/production.db}"
UPLOADS_DIR="${UPLOADS_DIR:-$SHARED_DIR/uploads}"
RELEASE_ENV="${RELEASE_ENV:-$SHARED_DIR/release.env}"
PREVIOUS_FILE="${PREVIOUS_FILE:-$SHARED_DIR/previous-release}"
KEEP_RELEASES="${KEEP_RELEASES:-4}"

ENVIRONMENT="production"
REPO=""
REF="HEAD"
FETCH=1
ROLLBACK=0
PRUNE_ONLY=0
DRY_RUN=0
VERIFY_STAGING=0
EXPECTED_ROLLBACK=""

phase="check"
release=""
release_created=0
service_stopped=0
switched=0
commit_written=0
previous_target=""
release_env_backup=""
build_home=""

usage() {
  cat <<'EOF'
Usage: deploy.sh [--environment production|staging] [--ref <git-ref>] [--repo <path>] [--no-fetch] [--verify-staging]
       deploy.sh [--environment production|staging] --rollback
       deploy.sh [--environment production|staging] --prune-only [--dry-run]

Build a new release, migrate only when needed, switch the current link,
and roll back if /api/health does not report the expected release.
Production is the default. Staging uses a separate service and data paths.

--rollback switches to the previous release and health-checks it. A failed
health check restores the release that was current. It does not build, migrate,
or seed.

KEEP_RELEASES defaults to 4, including the current release and three earlier
releases. The previous target counts toward the history. Set 0 to disable pruning.
--prune-only checks the active release and applies retention without switching it.
--dry-run lists the release directories that would be removed.
--expect-rollback <commit> requires the previous release to match that commit.

Does not seed the database and does not delete uploads.
EOF
}

die() {
  echo "deploy.sh: $*" >&2
  exit 1
}

if [[ "${EUID}" -eq 0 ]]; then
  SYSTEMCTL=(systemctl)
  CHOWN=(chown)
else
  SYSTEMCTL=(sudo -n systemctl)
  CHOWN=(sudo -n chown)
fi

while [[ $# -gt 0 ]]; do
  case "$1" in
    --environment)
      [[ $# -ge 2 ]] || die "--environment needs production or staging"
      ENVIRONMENT="$2"
      shift 2
      ;;
    --ref)
      [[ $# -ge 2 ]] || die "--ref needs a commit or branch"
      REF="$2"
      shift 2
      ;;
    --repo)
      [[ $# -ge 2 ]] || die "--repo needs a git checkout path"
      REPO="$2"
      shift 2
      ;;
    --no-fetch)
      FETCH=0
      shift
      ;;
    --verify-staging)
      VERIFY_STAGING=1
      shift
      ;;
    --rollback)
      ROLLBACK=1
      shift
      ;;
    --prune-only)
      PRUNE_ONLY=1
      shift
      ;;
    --dry-run)
      DRY_RUN=1
      shift
      ;;
    --expect-rollback)
      [[ $# -ge 2 && "$2" =~ ^[0-9a-f]{40}$ ]] || die "--expect-rollback needs a full commit"
      EXPECTED_ROLLBACK="$2"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      die "unknown argument: $1"
      ;;
  esac
done

case "$ENVIRONMENT" in
  production) ;;
  staging)
    RELEASES_DIR="/opt/aisubscr-staging-releases"
    CURRENT_LINK="/opt/aisubscr-staging-current"
    SHARED_DIR="/opt/aisubscr-staging-shared"
    SERVICE="aisubscr-staging.service"
    SERVICE_USER="aisubscr-staging"
    HEALTH_URL="http://127.0.0.1:3001/api/health"
    ENV_FILE="$SHARED_DIR/.env"
    DB_FILE="$SHARED_DIR/staging.db"
    UPLOADS_DIR="$SHARED_DIR/uploads"
    RELEASE_ENV="$SHARED_DIR/release.env"
    PREVIOUS_FILE="$SHARED_DIR/previous-release"
    REPO="${REPO:-/opt/aisubscr-staging}"

    # Reject aliases to production paths, including data paths left over from a failed setup.
    for staging_path in "$SHARED_DIR" "$RELEASES_DIR" "$ENV_FILE" "$DB_FILE" "$UPLOADS_DIR" "$RELEASE_ENV" "$PREVIOUS_FILE"; do
      [[ ! -L "$staging_path" ]] || die "staging path is a symlink: $staging_path"
    done
    if [[ -L "$CURRENT_LINK" ]]; then
      staging_current="$(readlink -f -- "$CURRENT_LINK" || true)"
      [[ "$staging_current" == "$RELEASES_DIR/"* ]] || die "staging current link is outside staging releases"
    fi
    [[ "$(readlink -f -- "$REPO" || true)" != /opt/aisubscr ]] || die "staging requires a separate checkout"
    readonly ENVIRONMENT RELEASES_DIR CURRENT_LINK SHARED_DIR SERVICE SERVICE_USER HEALTH_URL
    readonly ENV_FILE DB_FILE UPLOADS_DIR RELEASE_ENV PREVIOUS_FILE
    ;;
  *) die "invalid environment: $ENVIRONMENT" ;;
esac

if [[ "$VERIFY_STAGING" -eq 1 && ( "$ENVIRONMENT" != "production" || "$ROLLBACK" -eq 1 ) ]]; then
  die "--verify-staging is for forward production releases"
fi

if [[ "$ROLLBACK" -eq 1 && "$REF" != "HEAD" ]]; then
  die "--rollback does not take --ref"
fi
if [[ "$ROLLBACK" -eq 0 && -n "$EXPECTED_ROLLBACK" ]]; then
  die "--expect-rollback requires --rollback"
fi
if [[ "$PRUNE_ONLY" -eq 1 && ( "$ROLLBACK" -eq 1 || "$VERIFY_STAGING" -eq 1 || "$REF" != "HEAD" ) ]]; then
  die "--prune-only cannot be combined with a release or a rollback"
fi
if [[ "$DRY_RUN" -eq 1 && "$PRUNE_ONLY" -eq 0 ]]; then
  die "--dry-run requires --prune-only"
fi

if [[ -z "$REPO" ]]; then
  REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
fi

command -v node >/dev/null 2>&1 || die "node is required"
command -v curl >/dev/null 2>&1 || die "curl is required"
command -v flock >/dev/null 2>&1 || die "flock is required"
if [[ "$ROLLBACK" -eq 0 && "$PRUNE_ONLY" -eq 0 ]]; then
  command -v git >/dev/null 2>&1 || die "git is required"
  command -v npm >/dev/null 2>&1 || die "npm is required"
  git -C "$REPO" rev-parse --git-dir >/dev/null 2>&1 || die "$REPO is not a git repository"
  [[ -f "$ENV_FILE" ]] || die "missing $ENV_FILE"
  [[ -f "$DB_FILE" ]] || die "missing $DB_FILE"
  [[ -d "$UPLOADS_DIR" ]] || die "missing $UPLOADS_DIR (move the live public/uploads here; this script will not create or delete it)"
fi
if [[ -e "$CURRENT_LINK" && ! -L "$CURRENT_LINK" ]]; then
  die "$CURRENT_LINK exists and is not a symlink"
fi

switch_current() {
  local target="$1" link_dir tmp
  link_dir="$(dirname "$CURRENT_LINK")"
  mkdir -p -- "$link_dir"
  tmp="${link_dir}/.aisubscr-current.$$"
  ln -s "$target" "$tmp"
  if ! mv -Tf "$tmp" "$CURRENT_LINK"; then
    rm -f -- "$tmp"
    return 1
  fi
}

save_release_env() {
  if [[ -f "$RELEASE_ENV" && ! -L "$RELEASE_ENV" ]]; then
    release_env_backup="$(mktemp "$(dirname -- "$CURRENT_LINK")/.aisubscr-release-env.XXXXXX")"
    cp -Pp -- "$RELEASE_ENV" "$release_env_backup"
  fi
}

write_release_env() {
  local tmp
  tmp="$(mktemp "$(dirname -- "$CURRENT_LINK")/.aisubscr-release-env.XXXXXX")"
  printf 'GIT_COMMIT=%s\n' "$1" > "$tmp"
  chmod 600 "$tmp"
  mv -Tf -- "$tmp" "$RELEASE_ENV"
  commit_written=1
}

restore_release_env() {
  [[ "$commit_written" -eq 1 ]] || return 0
  if [[ -n "$release_env_backup" && -f "$release_env_backup" ]]; then
    mv -Tf -- "$release_env_backup" "$RELEASE_ENV"
    release_env_backup=""
  else
    rm -f -- "$RELEASE_ENV"
  fi
  commit_written=0
}

# Give the service user the release tree so next start can create .next/cache.
# -P does not walk symlinks: shared .env, the database, and uploads stay put.
own_release() {
  local dir="$1" real shared_real uploads_real
  [[ -n "$dir" && -d "$dir" ]] || return 0
  real="$(readlink -f -- "$dir")"
  shared_real="$(readlink -f -- "$SHARED_DIR")"
  uploads_real="$(readlink -f -- "$UPLOADS_DIR")"
  if [[ "$real" == "$shared_real" || "$real" == "$shared_real"/* || "$real" == "$uploads_real" || "$real" == "$uploads_real"/* ]]; then
    echo "deploy.sh: refusing to chown shared data at $dir" >&2
    return 1
  fi
  "${CHOWN[@]}" -RP -- "${SERVICE_USER}:" "$real"
}

release_directory() {
  local path="$1" parent root
  [[ -d "$path" && ! -L "$path" && "${path##*/}" =~ ^[0-9a-f]{40}$ ]] || return 1
  parent="$(readlink -f -- "$(dirname -- "$path")")" || return 1
  root="$(readlink -f -- "$RELEASES_DIR")" || return 1
  [[ "$parent" == "$root" ]]
}

release_can_be_removed() {
  local dir="$1" real live data_path reference target
  if ! release_directory "$dir"; then
    echo "deploy.sh: refusing to remove a path outside the versioned releases: $dir" >&2
    return 1
  fi
  real="$(readlink -f -- "$dir")"
  live="$(readlink -f -- "$CURRENT_LINK" 2>/dev/null || true)"
  if [[ "$real" == "$live" ]]; then
    echo "deploy.sh: keeping the current release: $dir" >&2
    return 1
  fi
  if [[ -L "$dir/public" || -L "$dir/prisma" ]]; then
    echo "deploy.sh: keeping $dir because its release directories are symlinks" >&2
    return 1
  fi
  for data_path in "$dir/.env" "$dir/public/uploads" "$dir/prisma/"*.db "$dir/prisma/"*.db-wal "$dir/prisma/"*.db-shm; do
    if [[ -e "$data_path" && ! -L "$data_path" ]]; then
      echo "deploy.sh: keeping $dir because it contains local configuration or data" >&2
      return 1
    fi
  done
  for reference in /proc/[0-9]*/cwd /proc/[0-9]*/exe; do
    [[ -L "$reference" ]] || continue
    target="$(readlink -- "$reference" 2>/dev/null)" || continue
    if [[ "$target" == "$real" || "$target" == "$real/"* ]]; then
      echo "deploy.sh: keeping $dir because a process is still using it" >&2
      return 1
    fi
  done
}

safe_rm_release() {
  local dir="$1"
  [[ -n "$dir" && -e "$dir" ]] || return 0
  release_can_be_removed "$dir" || return 1
  rm -rf --one-file-system -- "$dir"
}

rollback() {
  local restart=0 do_switch=0
  if [[ "$service_stopped" -eq 1 && "$switched" -eq 0 ]]; then
    restart=1
  fi
  if [[ "$switched" -eq 1 ]]; then
    if [[ -n "$previous_target" ]]; then
      do_switch=1
      restart=1
    else
      echo "deploy.sh: no previous release; stopping $SERVICE" >&2
      "${SYSTEMCTL[@]}" stop "$SERVICE" || true
    fi
    switched=0
  fi
  restore_release_env || echo "deploy.sh: could not restore $RELEASE_ENV" >&2
  if [[ "$restart" -eq 1 && -n "$previous_target" ]]; then
    own_release "$previous_target" || echo "deploy.sh: could not chown $previous_target to $SERVICE_USER" >&2
  fi
  if [[ "$do_switch" -eq 1 ]]; then
    switch_current "$previous_target" || echo "deploy.sh: could not restore $CURRENT_LINK" >&2
  fi
  if [[ "$restart" -eq 1 ]]; then
    "${SYSTEMCTL[@]}" restart "$SERVICE" || "${SYSTEMCTL[@]}" start "$SERVICE" || echo "deploy.sh: could not start $SERVICE" >&2
  fi
  service_stopped=0
}

on_exit() {
  local code=$?
  trap - EXIT
  if [[ -n "$build_home" ]]; then
    rm -rf -- "$build_home" || true
  fi
  if [[ "$code" -eq 0 ]]; then
    [[ -n "$release_env_backup" && -f "$release_env_backup" ]] && rm -f -- "$release_env_backup"
    exit 0
  fi
  if [[ "$phase" == "rolled_back" ]]; then
    exit "$code"
  fi
  echo "deploy.sh: failed during ${phase}" >&2
  case "$phase" in
    build)
      restore_release_env || true
      if [[ "$release_created" -eq 1 && "$switched" -eq 0 ]]; then
        safe_rm_release "$release" || true
      fi
      if [[ "$service_stopped" -eq 1 ]]; then
        rollback || true
      fi
      ;;
    stopped|switching|switched)
      rollback || true
      ;;
  esac
  exit "$code"
}

require_unit() {
  local wd exec_start env_files
  wd="$("${SYSTEMCTL[@]}" show -p WorkingDirectory --value "$SERVICE")"
  exec_start="$("${SYSTEMCTL[@]}" show -p ExecStart --value "$SERVICE")"
  env_files="$("${SYSTEMCTL[@]}" show -p EnvironmentFiles --value "$SERVICE")"
  [[ "$wd" == "$CURRENT_LINK" ]] || die "set WorkingDirectory=$CURRENT_LINK on $SERVICE (now: ${wd:-unset}). See docs/DEPLOY.md"
  [[ "$exec_start" == *"$CURRENT_LINK"* ]] || die "ExecStart must use $CURRENT_LINK. See docs/DEPLOY.md"
  [[ "$env_files" == *"$RELEASE_ENV"* ]] || die "add EnvironmentFile=$RELEASE_ENV to $SERVICE. See docs/DEPLOY.md"
  [[ "$env_files" == *"$ENV_FILE"* ]] || die "add EnvironmentFile=$ENV_FILE to $SERVICE. See docs/DEPLOY.md"
}

link_shared() {
  local extra placeholder
  [[ ! -L "$release/public" && ! -L "$release/prisma" ]] || die "public and prisma must be release directories"
  if [[ -d "$release/public/uploads" && ! -L "$release/public/uploads" ]]; then
    extra="$(find "$release/public/uploads" -mindepth 1 ! -name '.gitkeep' -print -quit || true)"
    [[ -z "$extra" ]] || die "the new release contains files under public/uploads; refusing to continue"
    # Extracted placeholder only (a gitkeep). The shared uploads directory is not this path.
    placeholder="$release/public/uploads"
    rm -rf -- "$placeholder"
  fi
  ln -sfn -- "$ENV_FILE" "$release/.env"
  mkdir -p -- "$release/prisma" "$release/public"
  if [[ -e "$release/prisma/production.db" && ! -L "$release/prisma/production.db" ]]; then
    die "refusing to replace a real database file inside the release"
  fi
  ln -sfn -- "$DB_FILE" "$release/prisma/production.db"
  ln -sfn -- "$UPLOADS_DIR" "$release/public/uploads"
}

health_matches() {
  HEALTH_EXPECT="$1" HEALTH_BODY="$2" HEALTH_ENVIRONMENT="$ENVIRONMENT" node -e '
    try {
      const health = JSON.parse(process.env.HEALTH_BODY);
      const commit = String(health.commit || "").toLowerCase();
      const expected = process.env.HEALTH_EXPECT.toLowerCase();
      const environment = health.environment || "production";
      process.exit(health.ok === true && health.db === true &&
        commit === expected && environment === process.env.HEALTH_ENVIRONMENT ? 0 : 1);
    } catch {
      process.exit(1);
    }
  '
}

wait_healthy() {
  local expected="$1" attempt body
  attempt=1
  while [[ "$attempt" -le 30 ]]; do
    body="$(curl -fsS --max-time 5 "$HEALTH_URL" 2>/dev/null || true)"
    if [[ -n "$body" ]] && health_matches "$expected" "$body"; then
      return 0
    fi
    sleep 1
    attempt=$((attempt + 1))
  done
  echo "deploy.sh: ${HEALTH_URL} did not report commit ${expected}" >&2
  return 1
}

inside_releases() {
  local dir="$1" real releases_real
  [[ -n "$dir" ]] || return 1
  real="$(readlink -f -- "$dir" 2>/dev/null || true)"
  releases_real="$(readlink -f -- "$RELEASES_DIR")"
  [[ -n "$real" && "$real" == "$releases_real/"* ]]
}

record_previous() {
  local target="$1" tmp real
  [[ -n "$target" && -d "$target" ]] || return 0
  real="$(readlink -f -- "$target")"
  inside_releases "$real" || return 0
  tmp="$(mktemp "$(dirname -- "$CURRENT_LINK")/.aisubscr-previous.XXXXXX")"
  printf '%s\n' "$real" > "$tmp"
  chmod 600 "$tmp"
  mv -Tf -- "$tmp" "$PREVIOUS_FILE"
}

# The recorded previous release, or the newest other commit directory.
select_previous() {
  local current="$1" recorded="" path real best="" best_mtime=-1 mtime
  current="$(readlink -f -- "$current")"
  if [[ -f "$PREVIOUS_FILE" && ! -L "$PREVIOUS_FILE" ]]; then
    IFS= read -r recorded < "$PREVIOUS_FILE" || recorded=""
  fi
  if [[ -n "$recorded" && -d "$recorded" ]]; then
    real="$(readlink -f -- "$recorded")"
    if [[ "$real" != "$current" ]] && release_directory "$real"; then
      printf '%s\n' "$real"
      return 0
    fi
  fi
  for path in "$RELEASES_DIR"/*; do
    release_directory "$path" || continue
    real="$(readlink -f -- "$path")"
    [[ "$real" == "$current" ]] && continue
    [[ "$(basename -- "$real")" =~ ^[0-9a-f]{40}$ ]] || continue
    mtime="$(stat -c '%Y' -- "$path")"
    if [[ "$mtime" -gt "$best_mtime" ]]; then
      best_mtime="$mtime"
      best="$real"
    fi
  done
  [[ -n "$best" ]] || return 1
  printf '%s\n' "$best"
}

perform_rollback() {
  local current previous sha
  [[ -L "$CURRENT_LINK" ]] || die "$CURRENT_LINK is not a symlink"
  current="$(readlink -f -- "$CURRENT_LINK" || true)"
  [[ -n "$current" && -d "$current" ]] || die "current release is missing"
  previous="$(select_previous "$current")" || die "no previous release to roll back to"
  sha="$(basename -- "$previous")"
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die "previous release is not a commit directory"
  [[ -z "$EXPECTED_ROLLBACK" || "$sha" == "$EXPECTED_ROLLBACK" ]] || die "previous release does not match the approved commit"
  previous_target="$current"
  phase="switching"
  save_release_env
  write_release_env "$sha"
  own_release "$previous" || die "could not chown $previous to $SERVICE_USER"
  switch_current "$previous" || die "could not switch $CURRENT_LINK"
  switched=1
  phase="switched"
  "${SYSTEMCTL[@]}" restart "$SERVICE"
  if ! wait_healthy "$sha"; then
    echo "deploy.sh: rolled-back release failed the health check; restoring ${current}" >&2
    rollback
    phase="rolled_back"
    exit 1
  fi
  phase="done"
  record_previous "$current" || echo "deploy.sh: could not record the release we left" >&2
  echo "deploy.sh: rolled back to ${sha}"
}

# Count the current release and the rollback target within the retention limit.
prune_old_releases() {
  local keep="$KEEP_RELEASES" path current_real previous_real root remaining mtime skipped=0
  [[ "$keep" =~ ^[0-9]{1,9}$ ]] || keep=4
  keep=$((10#$keep))
  [[ "$keep" -gt 0 ]] || return 0
  current_real="$(readlink -f -- "$CURRENT_LINK" 2>/dev/null || true)"
  if [[ ! -L "$CURRENT_LINK" ]] || ! release_directory "$current_real"; then
    echo "deploy.sh: cannot identify a current release for pruning" >&2
    return 1
  fi
  previous_real="$(select_previous "$current_real" || true)"
  remaining=$((keep - 1))
  if [[ -n "$previous_real" && "$remaining" -gt 0 ]]; then
    remaining=$((remaining - 1))
  fi
  root="$(readlink -f -- "$RELEASES_DIR")"
  while IFS=$'\t' read -r mtime path; do
    [[ "$path" == "$current_real" || "$path" == "$previous_real" ]] && continue
    if [[ "$remaining" -gt 0 ]]; then
      remaining=$((remaining - 1))
    elif [[ "$DRY_RUN" -eq 1 ]]; then
      if release_can_be_removed "$path"; then
        echo "deploy.sh: would prune $path"
      else
        skipped=1
      fi
    elif safe_rm_release "$path"; then
      echo "deploy.sh: pruned $path"
    else
      skipped=1
    fi
  done < <(
    for path in "$root"/*; do
      release_directory "$path" || continue
      mtime="$(stat -c '%Y' -- "$path")" || continue
      printf '%s\t%s\n' "$mtime" "$path"
    done | LC_ALL=C sort -nr
  )
  return "$skipped"
}

mkdir -p -- "$RELEASES_DIR"
exec 9>"$RELEASES_DIR/.deploy.lock"
if ! flock -n 9; then
  die "another deploy is running"
fi

trap on_exit EXIT
trap 'exit 143' TERM
trap 'exit 130' INT
require_unit

if [[ "$PRUNE_ONLY" -eq 1 ]]; then
  phase="prune"
  current_target="$(readlink -f -- "$CURRENT_LINK" 2>/dev/null || true)"
  [[ -L "$CURRENT_LINK" ]] && release_directory "$current_target" || die "current release is missing"
  wait_healthy "${current_target##*/}" || die "current release failed its health check"
  prune_old_releases
  exit 0
fi

if [[ "$ROLLBACK" -eq 1 ]]; then
  perform_rollback
  exit 0
fi

if [[ "$FETCH" -eq 1 ]]; then
  git -C "$REPO" fetch --prune origin
fi
SHA="$(git -C "$REPO" rev-parse --verify "${REF}^{commit}")"
[[ "$SHA" =~ ^[0-9a-f]{40}$ ]] || die "ref did not resolve to a full commit"

release="${RELEASES_DIR}/${SHA}"
if [[ -L "$CURRENT_LINK" ]]; then
  previous_target="$(readlink -f -- "$CURRENT_LINK" || true)"
  if [[ -n "$previous_target" && "$previous_target" == "$(readlink -f -- "$release" 2>/dev/null || true)" ]]; then
    wait_healthy "$SHA"
    echo "deploy.sh: ${SHA} is already the current healthy release"
    phase="done"
    exit 0
  fi
fi

if [[ "$VERIFY_STAGING" -eq 1 ]]; then
  staging_sha="$(curl -fsS --max-time 8 http://127.0.0.1:3001/api/health | node -e '
    const body = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
    if (body.ok !== true || body.db !== true || body.environment !== "staging" || !/^[0-9a-f]{40}$/.test(body.commit)) {
      process.exit(1);
    }
    process.stdout.write(body.commit);
  ')" || die "staging must report a healthy tested release"
  staging_tree="$(git -C /opt/aisubscr-staging rev-parse --verify "$staging_sha^{tree}")"
  target_tree="$(git -C "$REPO" rev-parse --verify "$SHA^{tree}")"
  [[ "$staging_tree" == "$target_tree" ]] || die "the release content differs from staging"
  script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  python3 "$script_dir/recovery.py" status --environment production
  echo "deploy.sh: ready from staging $staging_sha for production $SHA"
fi

phase="build"
[[ "$SERVICE_USER" =~ ^[a-z_][a-z0-9_-]{0,31}$ ]] || die "SERVICE_USER must be a simple account name"
id -u "$SERVICE_USER" >/dev/null 2>&1 || die "service user ${SERVICE_USER} does not exist"
if [[ -e "$release" ]]; then
  safe_rm_release "$release" || die "cannot replace an existing release at $release"
fi
mkdir -p -- "$release"
release_created=1
git -C "$REPO" archive --format=tar "$SHA" | tar -x --no-same-owner --no-same-permissions -C "$release"
link_shared

run_release() {
  if [[ "$EUID" -eq 0 ]]; then
    runuser -u "$SERVICE_USER" -- env HOME="$build_home" XDG_CACHE_HOME="$build_home/.cache" "$@"
  else
    "$@"
  fi
}

cd "$release" || die "cannot enter $release"
own_release "$release" || die "could not chown $release to $SERVICE_USER"
if [[ "$EUID" -eq 0 ]]; then
  build_home="$(mktemp -d /tmp/aisubscr-build.XXXXXXXX)"
  "${CHOWN[@]}" -- "${SERVICE_USER}:" "$build_home"
fi
export DATABASE_URL="file:$DB_FILE"
if [[ "$ENVIRONMENT" == "staging" ]]; then
  export AISUBSCR_ENV=staging
  export UPLOADS_DIR
  export NEXT_PUBLIC_SITE_URL=https://staging.aisubscr.com
  export PAYMENT_PROVIDER=mock MAIL_PROVIDER=console R2_PUBLIC_BASE_URL=""
fi

run_release env -u NODE_ENV npm ci --no-audit --no-fund
if [[ "$ENVIRONMENT" == "staging" && ! -L "$CURRENT_LINK" && ! -s "$DB_FILE" ]]; then
  run_release npx prisma migrate deploy
fi
run_release env NODE_ENV=production GIT_COMMIT="$SHA" npm run build

status_output="$(run_release npx prisma migrate status 2>&1)" && status_code=0 || status_code=$?
if [[ "$status_code" -eq 0 ]]; then
  pending=0
elif [[ "$status_output" == *"not yet been applied"* ]]; then
  pending=1
else
  die "prisma migrate status failed; the service was not stopped"
fi

if [[ "$pending" -eq 1 ]]; then
  phase="stopped"
  service_stopped=1
  "${SYSTEMCTL[@]}" stop "$SERVICE"
  run_release npx prisma migrate deploy
fi

save_release_env
write_release_env "$SHA"
phase="switching"
own_release "$release" || die "could not chown $release to $SERVICE_USER"
switch_current "$release" || die "could not switch $CURRENT_LINK"
switched=1
phase="switched"
"${SYSTEMCTL[@]}" restart "$SERVICE"

if ! wait_healthy "$SHA"; then
  echo "deploy.sh: switching back to the previous release" >&2
  rollback
  phase="rolled_back"
  exit 1
fi

phase="done"
record_previous "$previous_target" || echo "deploy.sh: could not record the previous release" >&2
prune_old_releases || true
echo "deploy.sh: ${SHA} is serving"
