#!/usr/bin/env bash
set -euo pipefail
cd /root/asakisah.id
exec 9>/tmp/asakisah-deploy.lock
flock -n 9 || { echo 'Another deployment is running' >&2; exit 1; }
revision=${1:?Expected tested git revision}
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo 'Invalid revision' >&2; exit 1; }
test -z "$(git status --porcelain)" || { echo 'Checkout has uncommitted changes' >&2; exit 1; }
git fetch origin main
if [[ $(git rev-parse FETCH_HEAD) != "$revision" ]]; then
  echo 'Skipping an outdated deployment'
  exit 0
fi
git merge --ff-only "$revision"
docker compose build
docker compose up -d --wait --wait-timeout 180
