#!/usr/bin/env bash
# Runs on the server. Triggered by GitHub Actions through a restricted SSH key.
# The requested target (prod or dev) arrives in SSH_ORIGINAL_COMMAND.
set -euo pipefail

TARGET="${SSH_ORIGINAL_COMMAND:-${1:-}}"
IMAGE_PREFIX=ghcr.io/vasylykserhiy/utility_hub

case "$TARGET" in
  prod)
    APP_DIR=/opt/utility-hub-dev
    TAG=prod
    SERVER_SERVICE=server
    WEB_SERVICE=web
    SERVER_CONTAINER=utility_server
    WEB_CONTAINER=utility_web
    SERVER_ENV_FILE=apps/server/.env.production.local
    ;;
  dev)
    APP_DIR=/opt/utility-hub-staging
    TAG=dev
    SERVER_SERVICE=server-dev
    WEB_SERVICE=web-dev
    SERVER_CONTAINER=utility_server_dev
    WEB_CONTAINER=utility_web_dev
    SERVER_ENV_FILE=.env.server
    ;;
  *)
    echo "Usage: deploy.sh prod|dev" >&2
    exit 2
    ;;
esac

cd "$APP_DIR"

exec 9>"/tmp/utility-hub-deploy-$TARGET.lock"
if ! flock -n 9; then
  echo "Another $TARGET deploy is already running" >&2
  exit 1
fi

previous_server=$(docker inspect "$SERVER_CONTAINER" --format '{{.Image}}' 2>/dev/null || true)
previous_web=$(docker inspect "$WEB_CONTAINER" --format '{{.Image}}' 2>/dev/null || true)

healthy() {
  docker exec "$SERVER_CONTAINER" node -e \
    "fetch('http://localhost:8080/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" \
    && docker exec "$WEB_CONTAINER" node -e \
    "fetch('http://localhost:3000/').then(r => process.exit(r.status < 500 ? 0 : 1)).catch(() => process.exit(1))"
}

wait_healthy() {
  for _ in $(seq 1 30); do
    if healthy >/dev/null 2>&1; then
      return 0
    fi
    sleep 2
  done
  return 1
}

echo "==> [$TARGET] Pulling images"
for attempt in 1 2 3; do
  if docker compose pull "$SERVER_SERVICE" "$WEB_SERVICE"; then
    break
  fi
  if [ "$attempt" -eq 3 ]; then
    echo "==> [$TARGET] Pull failed after $attempt attempts" >&2
    exit 1
  fi
  sleep $((attempt * 10))
done

if grep -q '^DATABASE_URL=' "$SERVER_ENV_FILE"; then
  echo "==> [$TARGET] Running database migrations"
  docker compose run --rm --no-deps "$SERVER_SERVICE" node dist/db/migrate.js
fi

echo "==> [$TARGET] Restarting containers"
docker compose up -d --no-deps "$SERVER_SERVICE" "$WEB_SERVICE"

echo "==> [$TARGET] Health check"
if wait_healthy; then
  echo "==> [$TARGET] Deploy OK"
  docker image prune -f >/dev/null
  exit 0
fi

echo "==> [$TARGET] Health check failed, rolling back" >&2
if [ -n "$previous_server" ]; then
  docker tag "$previous_server" "$IMAGE_PREFIX/server:$TAG"
fi
if [ -n "$previous_web" ]; then
  docker tag "$previous_web" "$IMAGE_PREFIX/web:$TAG"
fi
docker compose up -d --no-deps "$SERVER_SERVICE" "$WEB_SERVICE"

if wait_healthy; then
  echo "==> [$TARGET] Rolled back to the previous version" >&2
else
  echo "==> [$TARGET] Rollback is unhealthy too, check the server" >&2
fi
exit 1
