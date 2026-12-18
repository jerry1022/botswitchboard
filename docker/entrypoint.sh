#!/bin/sh
set -eu
CONFIG="${CONFIG_PATH:-/data/botswitchboard.config.json}"
mkdir -p "$(dirname "$CONFIG")"
if [ ! -f "$CONFIG" ]; then
  node dist/cli.js init --config "$CONFIG"
fi
exec node dist/cli.js start --config "$CONFIG"
