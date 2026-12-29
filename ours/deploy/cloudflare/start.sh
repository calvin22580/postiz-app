#!/usr/bin/env bash
# OURS: container start for the Cloudflare deployment.
# Redis holds a cache and short-lived upload sessions in memory only.
# On SIGTERM (a deploy, or Cloudflare moving the container) posts already being
# published get to finish first.
set -e
# OURS (2026-12-21): only the orchestrator is asked to stop, and it finishes
# what it is publishing (apps/orchestrator/src/ours/drain.service.ts, 3 minutes
# at most). The site stays up meanwhile. It is found through /proc because the
# image has no ps, and signalled directly because pm2 would restart it if the
# pnpm process around it went first. The container ends when this script does.
stop() {
  echo 'Stopping once the posts being published have finished'
  pid=''
  for proc in /proc/[0-9]*; do
    if tr '\0' ' ' 2>/dev/null < "$proc/cmdline" | grep -q '^node --.*orchestrator/src/main\.js'; then
      pid="${proc#/proc/}"
      kill -TERM "$pid" || true
      for _ in {1..200}; do
        kill -0 "$pid" 2>/dev/null || break
        sleep 1
      done
    fi
  done
  [ -n "$pid" ] || echo 'WARNING: no orchestrator found, so nothing was waited for'
  exit 0
}
trap stop TERM
# OURS (2026-12-19): started by the Worker in src/index.ts.
redis-server --daemonize yes --save '' --appendonly no --bind 127.0.0.1 --port 6379
nginx
# OURS (2026-12-15): distinguish hosted admission from ordinary self-hosts
# even if the reviewed code allowance is missing from the Worker.
export OURS_HOSTED_TRIAL_GUARD=true
# The pinned schema push must succeed before any app starts. PM2 then restarts
# an app that crashes, as upstream's `pnpm run pm2` did.
# OURS (2026-12-23): its output is kept beside pm2's log files, which the Worker
# reads (src/app.logs.ts), and a failed push waits for it to be read.
export PM2_HOME="${PM2_HOME:-/root/.pm2}"
mkdir -p "$PM2_HOME/logs"
bash ./ours/deploy/cloudflare/prisma-push.sh > >(tee "$PM2_HOME/logs/schema-push.log") 2>&1 || { status=$?; sleep 10; exit $status; }
# OURS (2026-12-21): Prisma would open 3 database connections per app on 1 vCPU,
# which made 50 people using the calendar at once queue for seconds. The database
# takes 25 in all, and the assistant's store and the schema push need a few.
# OURS (2026-12-28): with hundreds of posts due at once, waiting only 10 seconds
# for a connection sent some of them minutes late.
with_connections() {
  case "$DATABASE_URL" in
    *[?\&]connection_limit=*) echo "$DATABASE_URL" ;;
    *\?*) echo "$DATABASE_URL&connection_limit=$1&pool_timeout=30" ;;
    *) echo "$DATABASE_URL?connection_limit=$1&pool_timeout=30" ;;
  esac
}
pm2 start pnpm --cwd /app/apps/frontend --name frontend -- start
DATABASE_URL="$(with_connections 8)" pm2 start pnpm --cwd /app/apps/backend --name backend -- start
DATABASE_URL="$(with_connections 5)" pm2 start pnpm --cwd /app/apps/orchestrator --name orchestrator -- start
# In the background, because bash runs a trap only between foreground commands.
pm2 logs &
wait $!
