#!/usr/bin/env sh
# Run the atproto Postgres-backed integration tests with a local database,
# so a developer does not need to configure DATABASE_URL by hand.
#
#   sh scripts/test-atproto-integration.sh
#
# The tests skip cleanly when no database is reachable, but then they do not
# run — this script exists to make them run locally. If a DATABASE_URL is
# already set it is used as-is; otherwise a disposable postgres:16-alpine
# container (matching CI) is started on a free host port and removed again.
set -eu

cd "$(dirname "$0")/.."

if [ -z "${DATABASE_URL:-}" ]; then
  if ! command -v docker >/dev/null 2>&1; then
    echo "No DATABASE_URL set and docker is unavailable — cannot start a Postgres for the atproto integration tests." >&2
    exit 1
  fi
  port="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
  name="openpeeps-atproto-it-$port"
  echo "Starting $name (postgres:16-alpine) on 127.0.0.1:$port..."
  docker run -d --rm --name "$name" -p "$port:5432" \
    -e POSTGRES_USER=openpeeps -e POSTGRES_PASSWORD=openpeeps -e POSTGRES_DB=openpeeps \
    postgres:16-alpine >/dev/null
  trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
  export DATABASE_URL="postgresql://openpeeps:openpeeps@127.0.0.1:$port/openpeeps"
  i=0
  while [ $i -lt 30 ]; do
    if docker exec "$name" pg_isready -q 2>/dev/null; then
      break
    fi
    i=$((i + 1))
    sleep 1
  done
  docker exec "$name" pg_isready -q >/dev/null 2>&1 || {
    echo "Postgres did not become ready in time." >&2
    exit 1
  }
fi

pnpm --filter @openpeepshq/core exec vitest run src/atproto/ingest.integration.test.ts
