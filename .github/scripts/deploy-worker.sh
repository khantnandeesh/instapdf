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

service="$1" image="$2" version="$3"
region="${REGION:?}"

if ! gcloud run services describe "$service" --region "$region" --format='value(metadata.name)' >/dev/null 2>&1; then
  echo "::notice::${service} does not exist yet (Terraform not applied): server tools stay off."
  echo "WORKER_URL=" >> "$GITHUB_ENV"
  exit 0
fi

# The startup probe is set here (Terraform creates the service and then leaves the probe alone). A
# container is not ready until its warm-up is over (services/worker/app/warmup.py, at most 25 s), and
# Cloud Run only notices at the next probe: asked every second, a cold start waits at most 1 s for
# that, where every 3 s it waited up to 3. 60 tries, as before: a minute to start, then the revision fails.
# RENDER_URL is where the worker sends a web address to be printed (deploy-render.sh ran before this
# and wrote it to the environment); empty until the renderer exists, and address jobs are then refused
# by the web app before they are made.
gcloud run deploy "$service" --image "$image" --region "$region" --update-env-vars "APP_VERSION=${version},RENDER_URL=${RENDER_URL:-}" \
  --startup-probe "httpGet.path=/health,initialDelaySeconds=0,periodSeconds=1,timeoutSeconds=1,failureThreshold=60" --quiet
url="$(gcloud run services describe "$service" --region "$region" --format='value(status.url)')"
case "$url" in
  https://*.run.app) ;;
  *) echo "::error::${service} has no run.app address: '${url}'"; exit 1 ;;
esac
echo "WORKER_URL=${url}" >> "$GITHUB_ENV"
echo "::notice::${service} deployed: ${url}"
