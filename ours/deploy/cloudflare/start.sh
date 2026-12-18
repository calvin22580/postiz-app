#!/usr/bin/env bash
# OURS: container start for the Cloudflare deployment.
# Redis holds a cache and short-lived upload sessions in memory only.
# A container restart also interrupts outstanding worker tasks.
set -e
# OURS (2026-12-18): started by the Worker in src/index.ts, as before the
# maintenance prototype. No launcher-supplied boot ID is set, so the app's
# one-shot worker hooks stay inactive (see maintenance.md).
redis-server --daemonize yes --save '' --appendonly no --bind 127.0.0.1 --port 6379
nginx
# OURS (2026-12-15): distinguish hosted admission from ordinary self-hosts
# even if the reviewed code allowance is missing from the Worker.
export OURS_HOSTED_TRIAL_GUARD=true
# The pinned schema push must succeed before any app starts. PM2 then restarts
# an app that crashes, as upstream's `pnpm run pm2` did.
bash ./ours/deploy/cloudflare/prisma-push.sh
for app in frontend backend orchestrator; do
  pm2 start pnpm --cwd "/app/apps/$app" --name "$app" -- start
done
exec pm2 logs
