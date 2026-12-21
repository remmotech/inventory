#!/usr/bin/env bash
# Call relay (coturn) on this server. Run by deploy/update.sh; safe to run again.
# Most calls go straight phone to phone. When two networks can't reach each other, the call is
# passed through here instead (still encrypted end to end: the relay can't listen in).
#   - a shared secret in .env (the app hands out 12-hour passwords made from it)
#   - TLS on 5349 with the site's own certificate, when there is one (for strict networks)
#   - never relays into this server's private/internal addresses
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }
. /etc/inventory-deploy.env

ENV="$APP_DIR/.env"
MIN_PORT=49160
MAX_PORT=49260

has() { grep -qE "^$1=.+" "$ENV"; }
get() { grep -E "^$1=" "$ENV" | tail -n1 | cut -d= -f2- | tr -d '"'; }
put() {
  if grep -qE "^#?\s*$1=" "$ENV"; then sed -i -E "s|^#?\s*$1=.*|$1=$2|" "$ENV"
  else
    [ -z "$(tail -c1 "$ENV")" ] || echo >> "$ENV"
    echo "$1=$2" >> "$ENV"
  fi
}

echo "==> Call relay (coturn)"

if ! command -v turnserver >/dev/null 2>&1; then
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq coturn >/dev/null
fi

has TURN_SECRET || put TURN_SECRET "$(tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 48)"
put TURN_HOST "$DOMAIN"
SECRET=$(get TURN_SECRET)

# The site's certificate (whichever Let's Encrypt certificate covers the domain).
CERT_DIR=""
for d in /etc/letsencrypt/live/*/; do
  [ -f "$d/fullchain.pem" ] || continue
  if openssl x509 -in "$d/fullchain.pem" -noout -ext subjectAltName 2>/dev/null | grep -qE "DNS:($DOMAIN|\*\.${DOMAIN#*.})(,|$)"; then
    CERT_DIR="${d%/}"; break
  fi
done

TLS_LINES="no-tls"
if [ -n "$CERT_DIR" ]; then
  install -d -m 750 -o root -g turnserver /etc/coturn/certs
  mkdir -p /etc/letsencrypt/renewal-hooks/deploy
  # Copied (coturn can't read Let's Encrypt's own folder), and again after every renewal.
  cat > /etc/letsencrypt/renewal-hooks/deploy/inventory-coturn.sh <<HOOK
#!/bin/sh
# Written by deploy/turn-setup.sh: the call relay uses the site's certificate.
install -m 640 -o root -g turnserver "$CERT_DIR/fullchain.pem" /etc/coturn/certs/fullchain.pem
install -m 640 -o root -g turnserver "$CERT_DIR/privkey.pem" /etc/coturn/certs/privkey.pem
systemctl restart coturn >/dev/null 2>&1 || true
HOOK
  chmod 755 /etc/letsencrypt/renewal-hooks/deploy/inventory-coturn.sh
  install -m 640 -o root -g turnserver "$CERT_DIR/fullchain.pem" /etc/coturn/certs/fullchain.pem
  install -m 640 -o root -g turnserver "$CERT_DIR/privkey.pem" /etc/coturn/certs/privkey.pem
  TLS_LINES="tls-listening-port=5349
cert=/etc/coturn/certs/fullchain.pem
pkey=/etc/coturn/certs/privkey.pem
no-tlsv1
no-tlsv1_1"
  put TURN_TLS true
else
  echo "   ! No certificate found for $DOMAIN: the relay works, just without the extra TLS port." >&2
  put TURN_TLS false
fi
chown "$APP_USER:$APP_USER" "$ENV"

cat > /etc/turnserver.conf <<CONF
# Remmo Inventory call relay, written by deploy/turn-setup.sh (changes here are overwritten).
listening-port=3478
$TLS_LINES
realm=$DOMAIN
server-name=$DOMAIN
fingerprint
use-auth-secret
static-auth-secret=$SECRET
min-port=$MIN_PORT
max-port=$MAX_PORT
user-quota=12
total-quota=200
stale-nonce=600
no-cli
no-multicast-peers
syslog
simple-log
# Only relay to the internet, never into this server's or anyone's private networks.
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.0.0.0-192.0.0.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=198.18.0.0-198.19.255.255
denied-peer-ip=224.0.0.0-255.255.255.255
denied-peer-ip=::1
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
CONF
chmod 640 /etc/turnserver.conf
chgrp turnserver /etc/turnserver.conf 2>/dev/null || true

# Older packages only start when switched on here.
[ -f /etc/default/coturn ] && sed -i -E 's/^#?\s*TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn

# Firewall on this server (if it's on). A Linode Cloud Firewall needs the same ports.
if command -v ufw >/dev/null 2>&1 && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow 3478/udp >/dev/null; ufw allow 3478/tcp >/dev/null
  [ -n "$CERT_DIR" ] && ufw allow 5349/tcp >/dev/null
  ufw allow "$MIN_PORT:$MAX_PORT/udp" >/dev/null
fi

systemctl enable coturn >/dev/null 2>&1 || true
systemctl restart coturn
if systemctl is-active --quiet coturn; then
  echo "   Relay running. If you use a Linode Cloud Firewall, allow: UDP+TCP 3478, TCP 5349, UDP $MIN_PORT-$MAX_PORT."
else
  echo "   ! The relay didn't start: sudo journalctl -u coturn -n 30 (calls still work on most networks)." >&2
fi
