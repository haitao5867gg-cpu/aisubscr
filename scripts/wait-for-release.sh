#!/usr/bin/env bash
set -euo pipefail

environment="$1"
expected="$2"
[[ "$expected" =~ ^[0-9a-f]{40}$ ]]
case "$environment" in
  staging)
    endpoint=https://staging.aisubscr.com/api/health
    : "${CF_ACCESS_CLIENT_ID:?Missing staging health client ID}"
    : "${CF_ACCESS_CLIENT_SECRET:?Missing staging health client secret}"
    ;;
  production) endpoint=https://aisubscr.com/api/health ;;
  *) exit 2 ;;
esac

check() {
  if [[ "$environment" == staging ]]; then
    printf 'header = "CF-Access-Client-Id: %s"\nheader = "CF-Access-Client-Secret: %s"\n' \
      "$CF_ACCESS_CLIENT_ID" "$CF_ACCESS_CLIENT_SECRET" |
      curl --silent --show-error --fail --max-time 8 --config - "$endpoint"
  else
    curl --silent --show-error --fail --max-time 8 "$endpoint"
  fi
}

for ((attempt=1; attempt<=90; attempt++)); do
  if check 2>/dev/null | jq -e --arg sha "$expected" --arg env "$environment" '
    .ok == true and .db == true and .commit == $sha and (.environment // "production") == $env
  ' >/dev/null 2>&1; then
    printf '%s is healthy at %s\n' "$environment" "$expected"
    exit 0
  fi
  sleep 10
done
printf 'Timed out waiting for %s to serve %s. See aisubscr-cd.service on the host.\n' "$environment" "$expected" >&2
exit 1
