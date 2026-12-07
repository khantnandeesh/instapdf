#!/usr/bin/env bash
# What the deploy scripts share: sourced by deploy-worker.sh and deploy-render.sh (never run).
# Needs REGION in the environment.

# A container is not ready until its warm-up is over (services/worker/app/warmup.py, at most 25 s;
# for the renderer, Chromium's first start), and Cloud Run only notices at the next probe: asked
# every second, a cold start waits at most 1 s for that, where every 3 s it waited up to 3. 60
# tries: a minute to start, then the revision fails. Terraform creates the services and then leaves
# the probe alone, so the deploy sets it, the same for both.
STARTUP_PROBE="httpGet.path=/health,initialDelaySeconds=0,periodSeconds=1,timeoutSeconds=1,failureThreshold=60"

# service_exists <service>: is there such a Cloud Run service yet (Terraform applied)?
service_exists() {
  gcloud run services describe "$1" --region "${REGION:?}" --format='value(metadata.name)' >/dev/null 2>&1
}

# service_url <service>: prints the service's address, or fails if it is not a run.app one.
service_url() {
  local url
  url="$(gcloud run services describe "$1" --region "${REGION:?}" --format='value(status.url)')" || return 1
  case "$url" in
    https://*.run.app) printf '%s\n' "$url" ;;
    *) echo "::error::$1 has no run.app address: '${url}'" >&2; return 1 ;;
  esac
}
