#!/usr/bin/env bash
# Deploys the worker image to a worker service and writes that service's address to $GITHUB_ENV as
# WORKER_URL, for the web deploy that follows. Usage: deploy-worker.sh <service> <image> <version>
#
# The worker services are created by Terraform (infra/main.tf). Until that has been applied there is
# nothing to deploy to: this then says so and leaves WORKER_URL empty, and the web service runs
# without server tools (its job API answers "paused").
#
# Once the worker exists, a deploy of it that fails stops the workflow before the web service is
# deployed, on purpose: the two share the job contract, so the web app never goes out ahead of the
# worker it was tested with. The services already running stay as they were.
set -euo pipefail
# shellcheck source=.github/scripts/lib.sh
. "$(dirname "$0")/lib.sh"

service="$1" image="$2" version="$3"
region="${REGION:?}"

if ! service_exists "$service"; then
  echo "::notice::${service} does not exist yet (Terraform not applied): server tools stay off."
  echo "WORKER_URL=" >> "$GITHUB_ENV"
  exit 0
fi

# RENDER_URL is where the worker sends a web address to be printed (deploy-render.sh ran before this
# and wrote it to the environment); empty until the renderer exists, or when its deploy failed, and
# address jobs are then refused by the web app before they are made.
gcloud run deploy "$service" --image "$image" --region "$region" --update-env-vars "APP_VERSION=${version},RENDER_URL=${RENDER_URL:-}" \
  --startup-probe "$STARTUP_PROBE" --quiet
url="$(service_url "$service")"
echo "WORKER_URL=${url}" >> "$GITHUB_ENV"
echo "::notice::${service} deployed: ${url}"
