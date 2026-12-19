#!/usr/bin/env bash
# OURS (2026-12-19): the local deploy path (`pnpm run deploy`). It runs the
# same release gate as the GitHub workflow, on the same inputs: the vars in
# wrangler.jsonc, the *_CONFIRMED variables given on the command line, and the
# names of the secrets stored on the Worker. It sends no secrets: they stay on
# the Worker (README.md). Trial stages deploy only through the workflow.
set -euo pipefail
cd "$(dirname "$0")"

if compgen -v WORKER_ > /dev/null; then
  echo "WORKER_* variables are not sent from this path. Unset them; store Worker secrets with wrangler secret put." >&2
  exit 1
fi
node check-maintenance.mjs
# Reject conflicting local settings before calling Cloudflare.
stage="$(python3 -B check-controlled-trial.py --before-inventory)"
case "$stage" in
  closed|standard-recognise|standard-test-sales|standard-live-sales) ;;
  *)
    echo "Stage $stage deploys only through the GitHub workflow." >&2
    exit 1 ;;
esac
# A Worker keeps the secrets a deploy does not send. Check their names only.
inventory="$(pnpm exec wrangler secret list --format json)"
printf '%s' "$inventory" | python3 -B check-controlled-trial.py --locks
echo "Release gate passed: $stage"
# Wrangler's build command checks this stage again (check-controlled-trial.py --build).
OURS_DEPLOY_STAGE="$stage" pnpm exec wrangler deploy
