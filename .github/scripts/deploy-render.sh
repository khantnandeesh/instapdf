#!/usr/bin/env bash
# Deploys the render image to a renderer service and writes that service's address to $GITHUB_ENV as
# RENDER_URL, for the worker and web deploys that follow.
# Usage: deploy-render.sh <service> <image> <version> <web-service>
#
# The renderer services are created by Terraform (infra/main.tf, docs/specs/f14-html-to-pdf.md §3.2).
# Until that has been applied there is nothing to deploy to: this then says so and leaves RENDER_URL
# empty, and the web app refuses a web address as the source ("paused") while files still convert.
#
# A deploy of the renderer that fails does not stop the workflow, unlike the worker's: only one source
# of one tool needs the renderer, and neither the worker nor the web app shares a contract with it that
# a missing deploy could break. This then says so loudly, leaves RENDER_URL empty (so a web address is
# refused as "paused" by the worker and web revisions that go out next, and never sent to a renderer
# that did not take this version) and writes RENDER_FAILED=1 to $GITHUB_ENV. The workflow's last step
# reads that and fails the run once the worker and the web app are out, so the run still ends red.
#
# What the renderer is told, and all it is told: APP_VERSION and SITE_HOSTS, our own public host
# names (the web service's address, and the site's own domain when SITE_HOST is set). They end the
# user agent it sends ("... BerryPDF/1 (+https://<host>/html-to-pdf)") and are hosts its door
# refuses. No bucket, no database and no key is ever set on this service.
set -uo pipefail
# shellcheck source=.github/scripts/lib.sh
. "$(dirname "$0")/lib.sh"

service="$1" image="$2" version="$3" web="$4"
region="${REGION:?}"

if ! service_exists "$service"; then
  echo "::notice::${service} does not exist yet (Terraform not applied): web addresses stay off."
  echo "RENDER_URL=" >> "$GITHUB_ENV"
  exit 0
fi

deploy() {
  local web_url hosts
  web_url="$(gcloud run services describe "$web" --region "$region" --format='value(status.url)')" || return 1
  hosts="${web_url#https://}"
  # The site's own domain goes first when there is one: it is the link in the user agent.
  if [ -n "${SITE_HOST:-}" ]; then hosts="${SITE_HOST},${hosts}"; fi
  # With `www.` the bare domain is ours too (the door refuses a name and every name under it).
  case "${SITE_HOST:-}" in www.*) hosts="${hosts},${SITE_HOST#www.}" ;; esac
  case "$hosts" in
    *[!a-z0-9.,-]*|"") echo "::error::SITE_HOSTS would be '${hosts}': not a list of host names"; return 1 ;;
  esac
  # `^;^` makes ";" the separator between variables, so the comma can stay inside SITE_HOSTS.
  gcloud run deploy "$service" --image "$image" --region "$region" \
    --update-env-vars "^;^APP_VERSION=${version};SITE_HOSTS=${hosts}" \
    --startup-probe "$STARTUP_PROBE" --quiet || return 1
  url="$(service_url "$service")" || return 1
}

url=""
if deploy; then
  echo "RENDER_URL=${url}" >> "$GITHUB_ENV"
  echo "::notice::${service} deployed: ${url}"
else
  echo "::error title=The renderer was not deployed::${service} did not take ${version}. Web addresses are switched off (RENDER_URL is empty) for the worker and web revisions deployed next; files and pasted code convert as before. This run fails at its last step."
  echo "RENDER_URL=" >> "$GITHUB_ENV"
  echo "RENDER_FAILED=1" >> "$GITHUB_ENV"
fi
