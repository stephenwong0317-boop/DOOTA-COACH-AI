#!/bin/bash
set -e
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install Node.js LTS from https://nodejs.org/ and run this file again."
  read -r -p "Press Enter to close..."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "Installing app dependencies (first time only)..."
  npm install
fi

if [ ! -d "node_modules/electron" ]; then
  echo "Installing Electron desktop overlay (first time only)..."
  npm install -D electron electron-builder
fi

if [ ! -f "dist/index.html" ]; then
  echo "Building Personal Dota Coach (first time only)..."
  npm run build
fi

echo "Launching Personal Dota Coach..."
npm run app
