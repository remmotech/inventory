#!/usr/bin/env bash
# Pull the latest code and rebuild:  sudo bash /var/www/inventory/deploy/update.sh
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }
[ -f /etc/inventory-deploy.env ] || { echo "Run deploy/linode-setup.sh first." >&2; exit 1; }
. /etc/inventory-deploy.env

# `php` = the app's PHP version (via ~/bin), also for the page build.
as_app() { sudo -u "$APP_USER" -H bash -c "export PATH=/home/$APP_USER/bin:\$PATH; cd '$APP_DIR' && $*"; }

if [ "${1:-}" != "--no-pull" ]; then
  echo "==> Getting the latest code"
  git -C "$APP_DIR" pull --ff-only --quiet
  chown -R "$APP_USER:$APP_USER" "$APP_DIR"
fi

echo "==> PHP packages"
as_app "php /usr/local/bin/composer install --no-dev --optimize-autoloader --no-interaction --quiet"

# Live chat settings first: the web pages are built with them.
bash "$APP_DIR/deploy/reverb-setup.sh"
# Call relay (voice/video calls between networks that can't reach each other directly).
bash "$APP_DIR/deploy/turn-setup.sh" || echo "   ! Call relay setup didn't finish; calls still work on most networks." >&2

echo "==> Building the web pages"
as_app "npm ci --no-audit --no-fund --loglevel=error && npm run build >/dev/null"

echo "==> Database"
as_app "php artisan migrate --force"
# The database and its side files (WAL) belong to the app (not root), or saving fails.
chown "$APP_USER:$APP_USER" "$APP_DIR"/database/database.sqlite* 2>/dev/null || true
as_app "php artisan storage:link >/dev/null 2>&1 || true"

echo "==> Caches"
as_app "php artisan optimize >/dev/null"

systemctl reload "php${PHP_V}-fpm" 2>/dev/null || true
# Live chat runs the new code too.
systemctl restart inventory-reverb 2>/dev/null || echo "   ! The live chat service didn't start: sudo journalctl -u inventory-reverb -n 30" >&2
echo "==> Up to date: $(git -C "$APP_DIR" log --oneline -1)"
