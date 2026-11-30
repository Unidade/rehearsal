# syntax=docker/dockerfile:1.7
# Build from the repository root: pnpm compose build agent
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
RUN turbo prune @rehearsal/agent --docker

FROM pnpm-base AS builder
COPY --from=pruner /app/out/json/ ./
COPY --from=pruner /app/out/pnpm-lock.yaml /app/out/pnpm-workspace.yaml ./
RUN --mount=type=cache,id=rehearsal-pnpm-store,target=/var/cache/pnpm \
	pnpm install --store-dir /var/cache/pnpm --frozen-lockfile --ignore-scripts

COPY --from=pruner /app/out/full/ ./
RUN pnpm turbo run check-types --filter=@rehearsal/agent
RUN --mount=type=cache,id=rehearsal-pnpm-store,target=/var/cache/pnpm \
	pnpm --filter @rehearsal/agent deploy --store-dir /var/cache/pnpm --prod /deploy/agent

# LiveKit's native packages require glibc, and its native TLS layer requires the
# system CA store. The worker itself always executes on Node; pnpm is only the
# build-time package and deployment tool.
FROM node:${NODE_VERSION}-slim AS runner
RUN apt-get update -qq \
	&& apt-get install --no-install-recommends -y ca-certificates \
	&& rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
WORKDIR /app
RUN groupadd -r appgroup && useradd -r -g appgroup -m -d /home/appuser appuser
COPY --from=builder --chown=appuser:appgroup /deploy/agent/ ./

USER appuser

# Fail the image build for missing workspace exports, platform packages, or
# native LiveKit binaries instead of producing a container restart loop.
RUN node --input-type=module -e \
	"await import('@rehearsal/shared'); await import('@livekit/agents'); await import('@livekit/rtc-node')"

CMD ["node", "src/main.ts", "start"]
