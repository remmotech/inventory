#!/usr/bin/env bash
# Run an artisan command as the app, with the app's PHP:
#   sudo bash /var/www/inventory/deploy/artisan.sh user:create
#   sudo bash /var/www/inventory/deploy/artisan.sh android:publish
set -euo pipefail
[ "$(id -u)" -eq 0 ] || { echo "Run with sudo." >&2; exit 1; }
. /etc/inventory-deploy.env
exec sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && exec /usr/bin/php$PHP_V artisan $(printf '%q ' "$@")"
