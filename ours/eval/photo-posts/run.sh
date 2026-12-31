#!/usr/bin/env bash
# OURS: photos into posts. Bundles the runner with our path aliases and runs
# it, like ours/eval/photo-requests/run.sh. From the repo root:
#   ours/eval/photo-posts/run.sh --piles <folder>                        # demo maker, free: checks the plumbing
#   ANTHROPIC_API_KEY=… ours/eval/photo-posts/run.sh --piles <folder>    # Claude, paid
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
bundle="$PWD/node_modules/.cache/ours-eval/photo-posts.cjs"
node_modules/.bin/esbuild ours/eval/photo-posts/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$bundle" --log-level=error
# only what is in this shell counts: the app's modules read .env by themselves,
# and a key found there would turn a free run into a paid one
export ANTHROPIC_API_KEY="${ANTHROPIC_API_KEY-}" ANTHROPIC_BASE_URL="${ANTHROPIC_BASE_URL-}"
NODE_PATH="$PWD/node_modules" node "$bundle" "$@"
