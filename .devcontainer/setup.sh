#!/usr/bin/env bash
# One-time setup when the codespace is created: SQLite database, sample data, built frontend.
set -euo pipefail
cd "$(dirname "$0")/.."

composer install --no-interaction

if [ ! -f .env ]; then
    cp .env.example .env
    # Use SQLite instead of MySQL (database/database.sqlite).
    sed -i -E 's/^(DB_(HOST|PORT|DATABASE|USERNAME|PASSWORD)=)/# \1/' .env
    sed -i -E 's/^DB_CONNECTION=.*/DB_CONNECTION=sqlite/' .env
    php artisan key:generate --no-interaction
fi

# Point APP_URL at this codespace's forwarded address so links and assets work.
if [ -n "${CODESPACE_NAME:-}" ]; then
    url="https://${CODESPACE_NAME}-8000.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
    sed -i -E "s|^APP_URL=.*|APP_URL=${url}|" .env
fi

touch database/database.sqlite
php artisan migrate --seed --force --no-interaction
php artisan storage:link --no-interaction || true

npm ci
npm run build
