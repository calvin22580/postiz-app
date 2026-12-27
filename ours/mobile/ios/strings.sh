#!/bin/sh
# Brings Localizable.xcstrings up to date with the words in the code, after a
# build: ./strings.sh <the build's DerivedData folder>
set -e
cd "$(dirname "$0")"
find "$1/Build/Intermediates.noindex/Kanosena.build" -path '*/Kanosena*.build/*' -name '*.stringsdata' -print0 |
  xargs -0 xcrun xcstringstool sync Kanosena/Resources/Localizable.xcstrings --stringsdata
# one line for a sentence with nothing beside it
perl -0pi -e 's/\{\n\n\s*\}/{}/g' Kanosena/Resources/Localizable.xcstrings
