#!/usr/bin/env bash
# Runs on the server. Triggered by GitHub Actions through a restricted SSH key.
set -euo pipefail

APP_DIR=/opt/utility-hub-dev
SERVICES=(server web)
IMAGE_PREFIX=ghcr.io/vasylykserhiy/utility_hub

cd "$APP_DIR"

exec 9>/tmp/utility-hub-deploy.lock
if ! flock -n 9; then
  echo "Another deploy is already running" >&2
  exit 1
fi

declare -A previous
for service in "${SERVICES[@]}"; do
  previous[$service]=$(docker inspect "utility_$service" --format '{{.Image}}' 2>/dev/null || true)
done

healthy() {
  docker exec utility_server node -e \
    "fetch('http://localhost:8080/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" \
    && docker exec utility_web node -e \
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

echo "==> Pulling images"
docker compose pull "${SERVICES[@]}"

echo "==> Restarting containers"
docker compose up -d --no-deps "${SERVICES[@]}"

echo "==> Health check"
if wait_healthy; then
  echo "==> Deploy OK"
  docker image prune -f >/dev/null
  exit 0
fi

echo "==> Health check failed, rolling back" >&2
for service in "${SERVICES[@]}"; do
  if [ -n "${previous[$service]}" ]; then
    docker tag "${previous[$service]}" "$IMAGE_PREFIX/$service:prod"
  fi
done
docker compose up -d --no-deps "${SERVICES[@]}"

if wait_healthy; then
  echo "==> Rolled back to the previous version" >&2
else
  echo "==> Rollback is unhealthy too, check the server" >&2
fi
exit 1
