#!/usr/bin/env bash
# OURS: photo touch-ups. Bundles the photo editor check with our
# path aliases and runs it, like ours/eval/blog/run.sh. From the repo root:
#   ours/eval/photos/run.sh --set sample                         # demo editor, free
#   OURS_GEMINI_API_KEY=… ours/eval/photos/run.sh --set sample   # Nano Banana 3, about $0.25
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node_modules/.bin/esbuild ours/eval/photos/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$out/run.cjs" --log-level=warning
NODE_PATH="$PWD/node_modules" node "$out/run.cjs" "$@"
