#!/usr/bin/env bash
# Deploys the render image to a renderer service and writes that service's address to $GITHUB_ENV as
# RENDER_URL, for the worker and web deploys that follow.
# Usage: deploy-render.sh <service> <image> <version> <web-service>
#
# The renderer services are created by Terraform (infra/main.tf, docs/specs/f14-html-to-pdf.md §3.2).
# Until that has been applied there is nothing to deploy to: this then says so and leaves RENDER_URL
# empty, and the web app refuses a web address as the source ("paused") while files still convert.
#
# What the renderer is told, and all it is told: APP_VERSION and SITE_HOSTS, our own public host
# names (the web service's address, and the site's own domain when SITE_HOST is set). They end the
# user agent it sends ("... BerryPDF/1 (+https://<host>/html-to-pdf)") and are hosts its door
# refuses. No bucket, no database and no key is ever set on this service.
set -euo pipefail

service="$1" image="$2" version="$3" web="$4"
region="${REGION:?}"

if ! gcloud run services describe "$service" --region "$region" --format='value(metadata.name)' >/dev/null 2>&1; then
  echo "::notice::${service} does not exist yet (Terraform not applied): web addresses stay off."
  echo "RENDER_URL=" >> "$GITHUB_ENV"
  exit 0
fi

web_url="$(gcloud run services describe "$web" --region "$region" --format='value(status.url)')"
hosts="${web_url#https://}"
# The site's own domain goes first when there is one: it is the link in the user agent.
if [ -n "${SITE_HOST:-}" ]; then hosts="${SITE_HOST},${hosts}"; fi
# With `www.` the bare domain is ours too (the door refuses a name and every name under it).
case "${SITE_HOST:-}" in www.*) hosts="${hosts},${SITE_HOST#www.}" ;; esac
case "$hosts" in
  *[!a-z0-9.,-]*|"") echo "::error::SITE_HOSTS would be '${hosts}': not a list of host names"; exit 1 ;;
esac

# `^;^` makes ";" the separator between variables, so the comma can stay inside SITE_HOSTS.
# The probe: a container is ready when its warm-up is over (Chromium's first start), asked every second.
gcloud run deploy "$service" --image "$image" --region "$region" \
  --update-env-vars "^;^APP_VERSION=${version};SITE_HOSTS=${hosts}" \
  --startup-probe "httpGet.path=/health,initialDelaySeconds=0,periodSeconds=1,timeoutSeconds=1,failureThreshold=60" --quiet
url="$(gcloud run services describe "$service" --region "$region" --format='value(status.url)')"
case "$url" in
  https://*.run.app) ;;
  *) echo "::error::${service} has no run.app address: '${url}'"; exit 1 ;;
esac
echo "RENDER_URL=${url}" >> "$GITHUB_ENV"
echo "::notice::${service} deployed: ${url}"
