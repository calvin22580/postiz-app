#!/usr/bin/env bash
# OURS: photo touch-ups, "Ask for a change". Bundles the request check with
# our path aliases and runs it, like ours/eval/photos/run.sh. From the repo
# root:
#   ours/eval/photo-requests/run.sh                        # demo rules, free: checks the plumbing
#   ANTHROPIC_API_KEY=… ours/eval/photo-requests/run.sh    # Claude, about $0.15
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node_modules/.bin/esbuild ours/eval/photo-requests/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$out/run.cjs" --log-level=warning
NODE_PATH="$PWD/node_modules" node "$out/run.cjs" "$@"
