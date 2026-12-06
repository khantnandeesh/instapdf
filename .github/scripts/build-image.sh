#!/usr/bin/env bash
# Builds and pushes one of the two images made from services/worker, or reuses this week's.
# Usage: build-image.sh <name> <variable> [docker build flags...]
#   build-image.sh worker WORKER_IMAGE
#   build-image.sh render RENDER_IMAGE --target render
#
# An image is rebuilt when services/worker changed and at the first deploy of each week (for security
# updates): it is also tagged with that folder's git tree hash and the ISO week, and a commit that left
# the folder alone in the same week just gets the existing image under its own sha (prod promotes
# <name>:<sha>). The image's full name is written to $GITHUB_ENV as <variable>.
# Needs REGION, PROJECT_ID and SHA in the environment.
set -euo pipefail

name="$1" variable="$2"
shift 2
repo="${REGION:?}-docker.pkg.dev/${PROJECT_ID:?}/instapdf/${name}"
tree="$(git rev-parse "${SHA:?}:services/worker")-$(date -u +%Gw%V)"
echo "${variable}=${repo}:${SHA}" >> "$GITHUB_ENV"
if gcloud artifacts docker images describe "${repo}:tree-${tree}" >/dev/null 2>&1; then
  echo "::notice::services/worker unchanged this week (${tree}): reusing its ${name} image."
  gcloud artifacts docker tags add "${repo}:tree-${tree}" "${repo}:${SHA}" --quiet
else
  docker build "$@" -f services/worker/Dockerfile -t "${repo}:${SHA}" -t "${repo}:tree-${tree}" services/worker
  docker push "${repo}:${SHA}"
  docker push "${repo}:tree-${tree}"
fi
