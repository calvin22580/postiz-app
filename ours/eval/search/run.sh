#!/usr/bin/env bash
# OURS: "Searches that matter" (D1). Bundles the search data check with our
# path aliases and runs it, like ours/eval/blog/run.sh. From the repo root:
#   ours/eval/search/run.sh --set sample                       # Simulated, free
#   OURS_DATAFORSEO_LOGIN=… OURS_DATAFORSEO_PASSWORD=… ours/eval/search/run.sh --set sample
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node_modules/.bin/esbuild ours/eval/search/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$out/run.cjs" --log-level=warning
NODE_PATH="$PWD/node_modules" node "$out/run.cjs" "$@"
