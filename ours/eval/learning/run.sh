#!/usr/bin/env bash
# OURS: business learning. Reads one website and writes what the app would
# learn from it, with nothing saved anywhere else. From the repo root:
#   ours/eval/learning/run.sh --url bakery.example --learner demo
#   ANTHROPIC_API_KEY=… ours/eval/learning/run.sh --url bakery.example --out learned.json
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
# the name and address the reader gives websites: a plain one for tests
export NEXT_PUBLIC_BRAND_NAME="${NEXT_PUBLIC_BRAND_NAME:-WebsiteReader}"
export NEXT_PUBLIC_SOURCE_CODE_URL="${NEXT_PUBLIC_SOURCE_CODE_URL:-automated-website-test}"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node_modules/.bin/esbuild ours/eval/learning/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$out/run.cjs" --log-level=warning
NODE_PATH="$PWD/node_modules" node "$out/run.cjs" "$@"
