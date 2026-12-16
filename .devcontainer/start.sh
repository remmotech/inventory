#!/usr/bin/env bash
# Serves the app on port 8000. Runs each time VS Code attaches to the codespace
# (stays running in its own terminal); you can also run it yourself.
cd "$(dirname "$0")/.."

# Apply any new database changes that came with a `git pull` (safe to repeat).
php artisan migrate --force --no-interaction

# Stop any earlier server. `artisan serve` starts a separate PHP worker
# (resources/server.php); if only the parent is stopped, the worker keeps
# serving with no terminal and prints "Broken pipe" notices. Stop both.
pkill -f "artisan serve" 2>/dev/null || true
pkill -f "resources/server.php" 2>/dev/null || true

# Wait (up to ~5s) for port 8000 to be free.
for _ in 1 2 3 4 5 6 7 8 9 10; do
    if ! (exec 3<>/dev/tcp/127.0.0.1/8000) 2>/dev/null; then
        break
    fi
    sleep 0.5
done

exec php artisan serve --host=0.0.0.0 --port=8000
