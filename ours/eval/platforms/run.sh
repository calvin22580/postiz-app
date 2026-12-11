#!/usr/bin/env bash
# OURS: weekly posts for every channel. Bundles the platform test runner with
# our path aliases and runs it. From the repo root:
#   ours/eval/platforms/run.sh                                  # demo writer: free, checks the plumbing
#   ANTHROPIC_API_KEY=… ours/eval/platforms/run.sh --writer anthropic
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node_modules/.bin/esbuild ours/eval/platforms/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$out/run.cjs" --log-level=warning
NODE_PATH="$PWD/node_modules" node "$out/run.cjs" "$@"
