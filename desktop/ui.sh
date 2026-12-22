#!/bin/sh
# Builds the web UI and copies it into the desktop app.
set -e
cd "$(dirname "$0")/.."
npx webpack --mode production
rm -rf desktop/resources/ui
mkdir -p desktop/resources
cp -R build desktop/resources/ui
find desktop/resources/ui -name '*.map' -delete
rm -f desktop/resources/ui/service-worker* desktop/resources/ui/workbox*
