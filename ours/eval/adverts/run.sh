#!/usr/bin/env bash
# OURS: photo adverts. Bundles the advert maker check with our path aliases
# (into runs/, which git ignores) and runs it, like ours/eval/photos/run.sh.
# From the repo root:
#   ours/eval/adverts/run.sh --set sample                       # demo maker, free
#   OURS_FAL_API_KEY=… ours/eval/adverts/run.sh --set sample    # fal.ai, about $0.20 a photo
# Details and costs: ours/eval/README.md
set -euo pipefail
cd "$(dirname "$0")/../../.."
bundle="$PWD/ours/eval/adverts/runs/run.cjs"
node_modules/.bin/esbuild ours/eval/adverts/run.ts --bundle --platform=node --format=cjs \
  --packages=external --tsconfig=tsconfig.base.json --outfile="$bundle" --log-level=warning
NODE_PATH="$PWD/node_modules" node "$bundle" "$@"
