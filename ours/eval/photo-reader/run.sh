#!/usr/bin/env bash
# OURS: a hands-off month, the photo reader. Bundles it with our path aliases
# and runs it over a folder of photos, like ours/eval/photo-requests/run.sh.
# From the repo root:
#   ours/eval/photo-reader/run.sh --photos <folder>                        # demo reader, free: checks the plumbing
#   ANTHROPIC_API_KEY=… ours/eval/photo-reader/run.sh --photos <folder>    # Claude, under half a penny a photo
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node_modules/.bin/esbuild ours/eval/photo-reader/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$out/run.cjs" --log-level=warning
NODE_PATH="$PWD/node_modules" node "$out/run.cjs" "$@"
