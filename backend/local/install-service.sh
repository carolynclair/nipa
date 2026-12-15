#!/usr/bin/env bash
# Installs Rika's local server as a systemd user service, so it starts when you
# log in and restarts if it crashes. Run from anywhere: ./local/install-service.sh
# Remove it again with: systemctl --user disable --now nipa-rika
set -euo pipefail

BACKEND="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE="$(command -v node || true)"
if [[ -z "$NODE" ]]; then echo "Node isn't installed (need 22.6 or newer)." >&2; exit 1; fi
MAJOR="$("$NODE" -p 'process.versions.node.split(".")[0]')"
MINOR="$("$NODE" -p 'process.versions.node.split(".")[1]')"
if (( MAJOR < 22 || (MAJOR == 22 && MINOR < 6) )); then
  echo "Node $("$NODE" --version) is too old; Rika's server needs 22.6 or newer." >&2; exit 1
fi
if [[ ! -d "$BACKEND/node_modules" ]]; then (cd "$BACKEND" && npm install); fi

UNIT_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir -p "$UNIT_DIR"
cat > "$UNIT_DIR/nipa-rika.service" <<UNIT
[Unit]
Description=Nipa: Rika's local server
After=network-online.target ollama.service
Wants=network-online.target

[Service]
WorkingDirectory=$BACKEND
ExecStart=$NODE --experimental-strip-types --no-warnings $BACKEND/src/local.ts
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
UNIT

systemctl --user daemon-reload
systemctl --user enable --now nipa-rika
sleep 2
systemctl --user --no-pager status nipa-rika | head -n 5 || true
echo
echo "Installed. Logs: journalctl --user -u nipa-rika -f"
echo "Your app token is in $BACKEND/nipa.config.json"
echo "To keep it running while you're logged out too: loginctl enable-linger \$USER"
