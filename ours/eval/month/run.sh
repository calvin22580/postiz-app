#!/usr/bin/env bash
# OURS: a hands-off month of posts. Bundles the month runner with our path
# aliases and runs it. From the repo root:
#   ours/eval/month/run.sh                                       # demo: free, checks the plumbing
#   ANTHROPIC_API_KEY=… ours/eval/month/run.sh --maker code --cap 3
#   ANTHROPIC_API_KEY=… ours/eval/month/run.sh --maker managed --cap 6
#   ours/eval/month/run.sh gallery <a run's month>.json --colour "#1F6F8B"   # its pictures and videos: free
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
for file in check run gallery; do
  node_modules/.bin/esbuild "ours/eval/month/$file.ts" --bundle --platform=node --format=cjs \
    $([ "$file" != check ] && echo --packages=external) --tsconfig=tsconfig.base.json --outfile="$out/$file.cjs" --log-level=warning
done
script=run
if [ "${1:-}" = gallery ]; then script=gallery; shift; fi
NODE_PATH="$PWD/node_modules" node "$out/$script.cjs" "$@"
