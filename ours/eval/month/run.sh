#!/usr/bin/env bash
# OURS: a hands-off month of posts. Bundles the month runner with our path
# aliases and runs it. From the repo root:
#   ours/eval/month/run.sh                                       # demo: free, checks the plumbing
#   ANTHROPIC_API_KEY=… ours/eval/month/run.sh --maker code --cap 3
#   ANTHROPIC_API_KEY=… ours/eval/month/run.sh --maker managed --cap 6
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
for file in check run; do
  node_modules/.bin/esbuild "ours/eval/month/$file.ts" --bundle --platform=node --format=cjs \
    $([ "$file" = run ] && echo --packages=external) --tsconfig=tsconfig.base.json --outfile="$out/$file.cjs" --log-level=warning
done
NODE_PATH="$PWD/node_modules" node "$out/run.cjs" "$@"
