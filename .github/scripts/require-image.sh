#!/usr/bin/env bash
# Prod never builds: it promotes the exact image staging built and tested. This fails unless that
# image is there, and writes its full name to $GITHUB_ENV as <variable>.
# Usage: require-image.sh <name> <variable>      (needs REGION, PROJECT_ID and GITHUB_SHA)
set -euo pipefail

name="$1" variable="$2"
image="${REGION:?}-docker.pkg.dev/${PROJECT_ID:?}/instapdf/${name}:${GITHUB_SHA:?}"
if ! gcloud artifacts docker images describe "$image" >/dev/null 2>&1; then
  echo "::error::${image} not found. Let deploy-staging finish for ${GITHUB_SHA} first, then re-run."
  exit 1
fi
echo "${variable}=${image}" >> "$GITHUB_ENV"
