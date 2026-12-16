# syntax=docker/dockerfile:1.7
# Build from the repository root: pnpm compose build api
# The image serves the web SPA too, so it builds both workspaces.
# Follows https://turborepo.dev/docs/guides/tools/docker (prune) and
# https://pnpm.io/docker (store cache mount outside /pnpm, `pnpm deploy`).
# Node is the root devEngines pin, installed by `pnpm install`.

ARG PNPM_VERSION=12.11.2
ARG NODE_VERSION=24

FROM ghcr.io/pnpm/pnpm:${PNPM_VERSION} AS pnpm-base
ENV TURBO_TELEMETRY_DISABLED=1
WORKDIR /app

FROM pnpm-base AS pruner
# The turbo release must match the root devDependency, so it is read from there.
COPY package.json ./
RUN set -eu; \
	version="$(sed -n 's/^ *"turbo": "\([0-9][0-9.]*\)",\{0,1\}$/\1/p' package.json)"; \
	[ -n "$version" ]; \
	case "$(uname -m)" in \
		x86_64) target=x86_64-unknown-linux-musl ;; \
		aarch64) target=aarch64-unknown-linux-musl ;; \
		*) echo 'Unsupported architecture' >&2; exit 1 ;; \
	esac; \
	archive="turbo-$version-$target.tar.gz"; \
	release="https://github.com/vercel/turborepo/releases/download/v$version"; \
	cd /tmp; \
	curl -fsSL --retry 3 "$release/SHA256SUMS" -o SHA256SUMS; \
	curl -fsSL --retry 3 "$release/$archive" -o "$archive"; \
	awk -v name="$archive" '$2 == name && NF == 2 { print }' SHA256SUMS > turbo-checksum; \
	[ "$(wc -l < turbo-checksum)" -eq 1 ]; \
	sha256sum -c turbo-checksum; \
	[ "$(tar -tzf "$archive")" = turbo ]; \
	tar -xzf "$archive" -C /usr/local/bin turbo; \
	chmod 755 /usr/local/bin/turbo; \
	rm SHA256SUMS turbo-checksum "$archive"
COPY . .
# Prune follows package dependencies, not task dependencies, and the API never
# imports the web client, so both targets are named.
RUN turbo prune @rehearsal/api @rehearsal/web --docker

FROM pnpm-base AS builder
COPY --from=pruner /app/out/json/ ./
COPY --from=pruner /app/out/pnpm-lock.yaml /app/out/pnpm-workspace.yaml ./
RUN --mount=type=cache,id=rehearsal-pnpm-store,target=/var/cache/pnpm \
	pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --ignore-scripts

COPY --from=pruner /app/out/full/ ./
# @rehearsal/api#build depends on @rehearsal/web#build in turbo.json.
RUN pnpm turbo run build --filter=@rehearsal/api
RUN --mount=type=cache,id=rehearsal-pnpm-store,target=/var/cache/pnpm \
	pnpm --filter @rehearsal/api deploy --store-dir /var/cache/pnpm --prod /deploy/api
# The SPA is static files: only the build ships, beside the API it is served by.
RUN cp -r apps/web/dist /deploy/api/web-client \
	&& test -f /deploy/api/web-client/index.html \
	&& test -d /deploy/api/drizzle

FROM node:${NODE_VERSION}-slim AS runner
RUN apt-get update -qq \
	&& apt-get install --no-install-recommends -y ca-certificates gosu \
	&& rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3001
ENV WEB_CLIENT_ROOT=/app/web-client
WORKDIR /app
RUN groupadd -r appgroup \
	&& useradd -r -g appgroup -m -d /home/appuser appuser \
	&& mkdir -p /data /backups \
	&& chown appuser:appgroup /data /backups
COPY --from=builder --chown=appuser:appgroup /deploy/api/ ./

USER appuser
RUN node --input-type=module -e \
	"await import('@rehearsal/shared'); await import('@libsql/client'); await import('./dist/app.js')"
USER root

EXPOSE 3001

# Migrations are applied before the fixed foreground server process. To create
# an account in the image, run: pnpm compose exec api node
# scripts/provision-user.ts --role instructor --email … --password … --name …
# The named volume can outlive the image and may contain a database created by
# a different image user. SQLite needs the database file and its sidecars to
# be writable by the runtime user, so repair the whole data directory before
# dropping privileges.
CMD ["sh", "-c", "chown -R appuser:appgroup /data && exec gosu appuser sh -c 'node scripts/migrate.ts && exec node dist/server.js'"]
