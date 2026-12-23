#!/bin/sh
# Builds Ikili.app and a DMG. Run on a Mac, after desktop/ui.sh.
set -e
cd "$(dirname "$0")"
rm -rf dist stage && mkdir -p stage
cp -R main.js updater.js package.json package-lock.json resources ../LICENSE.md stage/
(cd stage && npm ci --omit=dev)
VERSION=$(node -p "require('./package.json').version")
npx --yes @electron/packager@latest stage Ikili --platform=darwin --arch=arm64 --electron-version=45.8.2 \
    --app-bundle-id=local.ikili.app --icon=build/icon.icns --no-prune --no-asar --out=dist
codesign --force --deep --sign - dist/Ikili-darwin-arm64/Ikili.app
ln -s /Applications dist/Ikili-darwin-arm64/Applications
ditto -c -k --keepParent dist/Ikili-darwin-arm64/Ikili.app "dist/Ikili-$VERSION-arm64.zip"
hdiutil create -volname Ikili -srcfolder dist/Ikili-darwin-arm64 -format UDZO "dist/Ikili-$VERSION.dmg"
rm -rf stage
