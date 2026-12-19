#!/usr/bin/env bash
# OURS (2026-12-19): the local deploy path (`pnpm run deploy`). It runs the
# same release gate as the GitHub workflow, on the same inputs: the vars in
# wrangler.jsonc, the *_CONFIRMED variables given on the command line, and the
# names of the secrets stored on the Worker. It sends no secrets: they stay on
# the Worker (README.md). The controlled and pilot trial stages deploy only
# through the workflow, which sends the tester's digest, so they can't be
# deployed while GitHub refuses this fork's workflows (since 18/12/2026).
set -euo pipefail
cd "$(dirname "$0")"

if compgen -v WORKER_ > /dev/null; then
  echo "WORKER_* variables are not sent from this path. Unset them; store Worker secrets with wrangler secret put." >&2
  exit 1
fi
# OURS (2026-12-19): this path reads no repository settings and sends no
# tester digest, so first-five's checks of those hold by construction.
gate() {
  WORKER_OURS_TRIAL_TEST_EMAIL_SHA256="" PRIVATE_SETTINGS_PRESENT=false \
    PRIVATE_TEST_CONFIRMED="${PRIVATE_TEST_CONFIRMED:-false}" python3 -B check-controlled-trial.py "$@"
}
node check-maintenance.mjs
# Reject conflicting local settings before calling Cloudflare.
stage="$(gate --before-inventory)"
case "$stage" in
  closed|standard-recognise|standard-test-sales|standard-live-sales|inventory-required) ;;
  *)
    echo "Stage $stage deploys only through the GitHub workflow." >&2
    exit 1 ;;
esac
# A Worker keeps the secrets a deploy does not send. Check their names only.
inventory="$(pnpm exec wrangler secret list --format json)"
printf '%s' "$inventory" | gate --locks
if [ "$stage" = inventory-required ]; then
  stage="$(printf '%s' "$inventory" | gate)"
fi
case "$stage" in
  closed|standard-recognise|standard-test-sales|standard-live-sales) ;;
  first-five|first-five+standard-recognise|first-five+standard-test-sales|first-five+standard-live-sales) ;;
  *)
    echo "Stage $stage deploys only through the GitHub workflow." >&2
    exit 1 ;;
esac
echo "Release gate passed: $stage"
# OURS (2026-12-19): record the deployed commit for the app's "Source code"
# link (AGPL section 13; the Dockerfile reads it). Only from a clean tree,
# whose commit holds the tracked source the image is built from, and only
# once origin has that commit (as of the last fetch), so the link never 404s.
commit=""
if [ -z "$(git status --porcelain 2>/dev/null || echo unknown)" ] &&
   [ -n "$(git for-each-ref --contains HEAD refs/remotes/origin 2>/dev/null)" ]; then
  commit="$(git rev-parse HEAD)"
else
  echo "Not a clean git tree at a pushed commit: the Source code link will open the repository, not a commit." >&2
fi
printf '%s\n' "$commit" > source-commit.txt
# Wrangler's build command checks this stage again (check-controlled-trial.py --build).
OURS_DEPLOY_STAGE="$stage" pnpm exec wrangler deploy
