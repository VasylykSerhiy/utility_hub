#!/usr/bin/env bash
# Hourly: reports to Healthchecks.io whether the root disk is below LIMIT percent full.
# A missing ping (server down) or a /fail ping (disk too full) sends an alert.
set -euo pipefail

cd "$(dirname "$0")"

LIMIT=85

. secrets/healthchecks.env

used=$(df --output=pcent / | tail -1 | tr -dc '0-9')
status=""
[ "$used" -lt "$LIMIT" ] || status="/fail"

curl -fsS -m 10 --retry 3 -o /dev/null \
  --data-raw "disk / ${used}% used (limit ${LIMIT}%)" "$HC_DISK_URL$status"
