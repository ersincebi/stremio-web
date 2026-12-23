#!/bin/sh
# Builds a Windows installer (Ikili-<version>-win-x64.exe). Can run on a Mac, after desktop/ui.sh.
set -e
cd "$(dirname "$0")"
rm -rf stage-win && mkdir -p stage-win
cp -R main.js updater.js package.json package-lock.json resources ../LICENSE.md stage-win/
cp build/icon.png stage-win/icon.png
(cd stage-win && npm ci --omit=dev --os=win32 --cpu=x64)
VERSION=$(node -p "require('./package.json').version")
mkdir -p dist
npx --yes electron-builder@latest --projectDir stage-win --win nsis --x64 --publish never \
    -c.electronVersion=45.8.2 -c.appId=local.ikili.app -c.productName=Ikili -c.asar=false \
    -c.win.icon=icon.png -c.directories.output=../dist \
    -c.nsis.oneClick=true -c.nsis.perMachine=false -c.nsis.deleteAppDataOnUninstall=false \
    "-c.artifactName=Ikili-\${version}-win-x64.exe"
rm -rf stage-win
