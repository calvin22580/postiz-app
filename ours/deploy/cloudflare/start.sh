#!/usr/bin/env bash
# OURS: container start for the Cloudflare deployment.
# Redis holds a cache and short-lived upload sessions in memory only.
# A container restart also interrupts outstanding worker tasks.
set -e
# OURS (2026-12-16): refuse a legacy launcher and repeated entry on this disk.
: "${OURS_MANAGED_BOOT:?Requires controlled launch}"
mkdir /run/kanosena-boot
redis-server --daemonize yes --save '' --appendonly no --bind 127.0.0.1 --port 6379
nginx
# OURS (2026-12-15): distinguish hosted admission from ordinary self-hosts
# even if the reviewed code allowance is missing from the Worker.
export OURS_HOSTED_TRIAL_GUARD=true
# Keep the schema push and all three apps. Never revive a writer after
# an ambiguous exit or kill outstanding calls to restart another process.
bash ./ours/deploy/cloudflare/prisma-push.sh
for app in frontend backend orchestrator; do
  pm2 start pnpm --cwd "/app/apps/$app" --name "$app" --no-autorestart -- start
done
exec pm2 logs
