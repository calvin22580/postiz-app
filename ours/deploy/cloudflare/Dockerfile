# OURS: production image for the Cloudflare Containers deployment.
# Based on upstream's Dockerfile.dev (same Node, pnpm, build and nginx + pm2
# start), plus a local Redis. Only the folders the build needs are copied, so
# a developer's .env (API keys) can never end up in an image layer.
# Build context is the repo root (see wrangler.jsonc). Details: README.md here.
FROM node:22.24.0-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ \
    make \
    python3-pip \
    bash \
    nginx \
    redis-server \
    ca-certificates \
&& rm -rf /var/lib/apt/lists/*

RUN addgroup --system www \
 && adduser --system --ingroup www --home /www --shell /usr/sbin/nologin www \
 && mkdir -p /www /uploads \
 && chown -R www:www /www /var/lib/nginx

RUN npm --no-update-notifier --no-fund --global install pnpm@10.6.1 pm2

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json tsconfig.json version.txt i18n.json i18n.lock /app/
COPY apps /app/apps
COPY libraries /app/libraries
COPY var /app/var
COPY var/docker/nginx.conf /etc/nginx/nginx.conf
# Cloudflare terminates HTTPS and our Worker sends X-Forwarded-Proto: https.
# Pass that on instead of nginx's own scheme (http), so app redirects stay on https.
RUN sed -i 's/X-Forwarded-Proto \$scheme/X-Forwarded-Proto $http_x_forwarded_proto/' /etc/nginx/nginx.conf \
 && grep -q 'X-Forwarded-Proto $http_x_forwarded_proto' /etc/nginx/nginx.conf
COPY ours/deploy/cloudflare/start.sh ours/deploy/cloudflare/prisma-push.sh /app/ours/deploy/cloudflare/

# Cloudflare rejects image layers with more than 100,000 hard links, and pnpm
# hard-links every package from its store. Install by copying, drop the store
# in the same layer, and break any hard links the build leaves behind.
RUN pnpm install --package-import-method=copy \
 && rm -rf "$(pnpm store path)" /root/.cache/pnpm \
 && echo "hard-linked files after install: $(find /app /usr/local -xdev -type f -links +1 | wc -l)"
# OURS (2026-12-19): deploy.sh records the commit it deploys in source-commit.txt
# (gitignored). The frontend build bakes it into the "Source code" link, so the
# link opens the exact source that is running (AGPL section 13). The [t] makes
# the file optional (start.sh, unchanged, keeps the COPY valid without it):
# without it the link opens the repository. Copied after the install, so a new
# commit does not invalidate the cached install layer.
# OURS (2026-12-28): NEXT_PUBLIC_OURS_SMALL_PICTURES makes the media library ask
# Cloudflare for small copies of its pictures. It shows the full ones while
# Transformations is off for the zone (ours/speed/small.picture.ts).
COPY ours/deploy/cloudflare/start.sh ours/deploy/cloudflare/source-commit.tx[t] /app/ours/deploy/cloudflare/
RUN NEXT_PUBLIC_SOURCE_COMMIT="$(cat ours/deploy/cloudflare/source-commit.txt 2>/dev/null)" \
    NEXT_PUBLIC_OURS_SMALL_PICTURES=https://media.kanosena.com \
    NODE_OPTIONS="--max-old-space-size=4096" pnpm run build \
 && find /app -xdev -type f -links +1 -exec sh -c 'for f; do cp -p "$f" "$f.unlink" && mv -f "$f.unlink" "$f"; done' sh {} + \
 && echo "hard-linked files after build: $(find /app /usr/local -xdev -type f -links +1 | wc -l)"

ENV NODE_ENV=production
EXPOSE 5000
CMD ["bash", "/app/ours/deploy/cloudflare/start.sh"]
