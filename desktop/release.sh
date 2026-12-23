#!/bin/sh
# Publishes the build in dist/ as a GitHub release; running copies of Ikili offer it as an update.
# Bump "version" in desktop/package.json, run ui.sh and package-mac.sh, then this.
set -e
cd "$(dirname "$0")"
VERSION=$(node -p "require('./package.json').version")
gh release create "v$VERSION" "dist/Ikili-$VERSION-arm64.zip" "dist/Ikili-$VERSION.dmg" \
    -R ersincebi/stremio-web --target development --title "Ikili $VERSION" --notes "${1:-Ikili $VERSION}"
