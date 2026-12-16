#!/usr/bin/env bash
# Serves the app on port 8000. Runs each time VS Code attaches to the codespace
# (stays running in its own terminal); you can also run it yourself.
cd "$(dirname "$0")/.."

# Apply any new database changes that came with a `git pull` (safe to repeat).
php artisan migrate --force --no-interaction

pkill -f "artisan serve" 2>/dev/null || true
exec php artisan serve --host=0.0.0.0 --port=8000
