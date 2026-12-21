#!/usr/bin/env bash
# Live chat (Laravel Reverb) on this server. Run by deploy/update.sh; safe to run again.
#   - keys and settings in .env (only added when missing)
#   - an always-running service: inventory-reverb (starts by itself after a reboot)
#   - Apache passes the chat's WebSocket address through to it
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }
. /etc/inventory-deploy.env

ENV="$APP_DIR/.env"
PORT="${REVERB_PORT_LOCAL:-8085}"   # only on this server (127.0.0.1), never open to the internet

has() { grep -qE "^$1=.+" "$ENV"; }
get() { grep -E "^$1=" "$ENV" | tail -n1 | cut -d= -f2- | tr -d '"'; }
put() {
  if grep -qE "^#?\s*$1=" "$ENV"; then sed -i -E "s|^#?\s*$1=.*|$1=$2|" "$ENV"
  else
    # Start on a new line even if the file doesn't end with one.
    [ -z "$(tail -c1 "$ENV")" ] || echo >> "$ENV"
    echo "$1=$2" >> "$ENV"
  fi
}
rand() { tr -dc 'a-z0-9' < /dev/urandom | head -c "$1"; }

echo "==> Live chat (Reverb)"

# Keys: made once, then kept.
has REVERB_APP_ID     || put REVERB_APP_ID "$(tr -dc '0-9' < /dev/urandom | head -c 6)"
has REVERB_APP_KEY    || put REVERB_APP_KEY "$(rand 20)"
has REVERB_APP_SECRET || put REVERB_APP_SECRET "$(rand 32)"
KEY=$(get REVERB_APP_KEY)

# The app sends events to Reverb on this server directly…
put REVERB_HOST 127.0.0.1
put REVERB_PORT "$PORT"
put REVERB_SCHEME http
put REVERB_SERVER_HOST 127.0.0.1
put REVERB_SERVER_PORT "$PORT"
[ "$(get BROADCAST_CONNECTION)" = "reverb" ] || put BROADCAST_CONNECTION reverb
# …and phones/browsers connect through Apache, over https, on the site's own address.
# Encrypted messages are bigger than plain text: allow up to 200 KB per message (default 10 KB).
put REVERB_MAX_REQUEST_SIZE 200000
put REVERB_APP_MAX_MESSAGE_SIZE 200000
put VITE_REVERB_APP_KEY "$KEY"
put VITE_REVERB_HOST "$DOMAIN"
put VITE_REVERB_PORT 443
put VITE_REVERB_SCHEME https
chown "$APP_USER:$APP_USER" "$ENV"

# Something else already on that port?
if ss -ltnH "sport = :$PORT" 2>/dev/null | grep -q . && ! systemctl is-active --quiet inventory-reverb; then
  echo "   ! Port $PORT is already used by another program. Run with REVERB_PORT_LOCAL=<free port> to pick another." >&2
fi

# The service.
PHP_BIN=$(command -v "php${PHP_V}" || command -v php)
cat > /etc/systemd/system/inventory-reverb.service <<UNIT
[Unit]
Description=Remmo Inventory live chat (Laravel Reverb)
After=network.target

[Service]
User=$APP_USER
Group=$APP_USER
WorkingDirectory=$APP_DIR
ExecStart=$PHP_BIN artisan reverb:start --host=127.0.0.1 --port=$PORT
Restart=always
RestartSec=3
LimitNOFILE=10000

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable inventory-reverb >/dev/null 2>&1

# Apache: only Reverb's own address (/app/<key>) goes to it; the app's other /app/... pages
# (Android updates) stay with the app.
if [ "${WEB:-apache}" = "apache" ]; then
  a2enmod -q proxy proxy_http proxy_wstunnel >/dev/null
  cat > /etc/apache2/inventory-reverb.conf <<CONF
# Live chat (Laravel Reverb), written by deploy/reverb-setup.sh.
ProxyPass "/app/$KEY" "ws://127.0.0.1:$PORT/app/$KEY"
ProxyPassReverse "/app/$KEY" "ws://127.0.0.1:$PORT/app/$KEY"
CONF
  INC=/etc/apache2/inventory-app.conf
  if [ -f "$INC" ] && ! grep -q "inventory-reverb.conf" "$INC"; then
    printf '\n# Live chat\nIncludeOptional /etc/apache2/inventory-reverb.conf\n' >> "$INC"
  fi
  if apache2ctl configtest >/dev/null 2>&1; then
    systemctl reload apache2
  else
    apache2ctl configtest || true
    echo "   ! Apache didn't accept the chat settings; chat still works, just checking every few seconds instead of live." >&2
  fi
else
  echo "   ! nginx: add a WebSocket proxy for /app/$KEY to 127.0.0.1:$PORT (ask Claude)." >&2
fi
