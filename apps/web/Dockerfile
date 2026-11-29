# Build context: repository root.  docker build -f apps/web/Dockerfile .
# Base image from Google's Docker Hub mirror: same official image, avoids anonymous pull rate limits (429).
FROM mirror.gcr.io/library/node:22-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter web...
COPY apps/web apps/web
# F23 cloud sources: public IDs only (never secrets), inlined at build. Unset means the feature is off.
ARG NEXT_PUBLIC_CLOUD_SOURCES="" NEXT_PUBLIC_DROPBOX_APP_KEY="" NEXT_PUBLIC_GOOGLE_CLIENT_ID="" \
    NEXT_PUBLIC_ONEDRIVE_CLIENT_ID=""
# Set (https://storage.googleapis.com/<bucket>) when the fonts bucket holds a library: /fonts/lib/*
# is then passed through to it and no copy of the fonts is built into the image.
ARG FONTS_ORIGIN=""
# IP_SW=off: the service worker's kill switch (docs/perf/loading.md). Ships a worker that empties its
# caches and unregisters, and pages unregister any worker they find.
ARG IP_SW=""
# IP_DEPLOY_BUILD=1: the deployed image builds the test-only fixture routes (/test-fixtures/*) as plain
# 404s, a second gate after the middleware's runtime IP_TEST_FIXTURES check (F25 AC-623).
RUN FONTS_ORIGIN="$FONTS_ORIGIN" IP_SW="$IP_SW" IP_DEPLOY_BUILD=1 pnpm --filter web build

FROM mirror.gcr.io/library/node:22-alpine AS run
WORKDIR /app
ENV NODE_ENV=production PORT=8080 HOSTNAME=0.0.0.0
COPY --from=build /repo/apps/web/.next/standalone ./
COPY --from=build /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 8080
CMD ["node", "apps/web/server.js"]
