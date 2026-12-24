#!/usr/bin/env bash
# OURS: brand test. Bundles the runner with our path aliases and runs one
# step. From the repo root, free, on the made-up sample:
#   ours/eval/brands/run.sh sample
# With real companies, in a folder outside the repository:
#   ours/eval/brands/run.sh posts --data ~/brand-test
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
node_modules/.bin/esbuild ours/eval/brands/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$out/run.cjs" --log-level=warning
run() { NODE_PATH="$PWD/node_modules" node "$out/run.cjs" "$@"; }
if [ "${1:-}" = sample ]; then
  rm -rf ours/eval/brands/runs/sample
  mkdir -p ours/eval/brands/runs
  cp -R ours/eval/brands/sample ours/eval/brands/runs/sample
  run today
  run rate --round sample
  run report --round sample
else
  run "$@"
fi
