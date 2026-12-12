#!/usr/bin/env bash
# Encrypts the given dumps with the age public key and copies them to Cloudflare R2.
# Only the public key lives on the server, so these copies can be decrypted only
# with the private key kept in Bitwarden.
# Old copies are removed by a lifecycle rule on the bucket (delete after 30 days),
# so the R2 token needs only write access and cannot list or delete backups.
# Usage: offsite.sh backups/utility_prod-....dump [more dumps]
set -euo pipefail

cd "$(dirname "$0")"
umask 077

set -a
. secrets/r2.env
set +a
export RCLONE_CONFIG=/dev/null
export RCLONE_CONFIG_R2_TYPE=s3
export RCLONE_CONFIG_R2_PROVIDER=Cloudflare
export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
export RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT"
export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
# R2 rejects the HEAD ?versionId= check that rclone 1.60 sends after an upload;
# the upload itself is still verified by its MD5 checksum.
export RCLONE_CONFIG_R2_NO_HEAD=true

recipient=$(cat secrets/age.pub)

for file in "$@"; do
  name=$(basename "$file").age
  age -r "$recipient" -o "$file.age" "$file"
  rclone copyto "$file.age" "r2:$R2_BUCKET/$name"
  rm -f "$file.age"
  echo "$(date -u +%FT%TZ) $name uploaded to R2"
done
