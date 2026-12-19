#!/usr/bin/env bash
# Hosted only. Run from the image WORKDIR (/app), with no dlx cache or auto-install.
set -eu
export PRISMA_GENERATE_SKIP_AUTOINSTALL=1 CHECKPOINT_DISABLE=1
node -e '
  const root = require("./package.json");
  for (const [name, pin] of [["prisma", root.devDependencies.prisma],
                             ["@prisma/client", root.dependencies["@prisma/client"]]]) {
    const pkg = require("./node_modules/" + name + "/package.json");
    if (pin !== "6.5.0" || pkg.name !== name || pkg.version !== pin) {
      throw new Error("Expected pinned and installed " + name + " 6.5.0");
    }
  }
'
cli=./node_modules/prisma/build/index.js
schema=./libraries/nestjs-libraries/src/database/prisma/schema.prisma
# Make client generation a separate required step before changing the database.
node "$cli" generate --schema "$schema"
exec node "$cli" db push --skip-generate --schema "$schema"
