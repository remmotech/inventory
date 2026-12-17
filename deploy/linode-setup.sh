#!/usr/bin/env bash
# One-time setup of the inventory app on an Ubuntu/Debian server (e.g. a Linode).
# Leaves any existing website on the server alone: the app gets its own
# subdomain, its own nginx site, its own PHP-FPM pool and its own Linux user.
#
#   sudo DOMAIN=inventory.shiyaswebsite.com LE_EMAIL=you@example.com bash linode-setup.sh
#
# Safe to run again: steps that are already done are skipped.
set -euo pipefail

DOMAIN="${DOMAIN:-inventory.shiyaswebsite.com}"
LE_EMAIL="${LE_EMAIL:-}"
REPO="${REPO:-git@github.com:remmotech/inventory.git}"
BRANCH="${BRANCH:-scan-to-add}"
APP_USER="${APP_USER:-inventory}"
APP_DIR="${APP_DIR:-/var/www/inventory}"
PHP_V="${PHP_V:-8.4}"
NODE_MAJOR=22

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mXX %s\033[0m\n' "$*" >&2; exit 1; }
as_app() { sudo -u "$APP_USER" -H bash -c "cd '$APP_DIR' && $*"; }

[ "$(id -u)" -eq 0 ] || die "Run with sudo (as root)."
. /etc/os-release
case "${ID:-}" in ubuntu|debian) ;; *) die "This script supports Ubuntu and Debian (found: ${PRETTY_NAME:-unknown})." ;; esac

# --- 1. Look before touching anything ----------------------------------------
say "Checking the server"
WEB=""
if ss -ltnp 2>/dev/null | grep -E ':(80|443)\s' | grep -q apache2; then WEB=apache
elif ss -ltnp 2>/dev/null | grep -E ':(80|443)\s' | grep -q nginx; then WEB=nginx
elif ss -ltnp 2>/dev/null | grep -qE ':(80|443)\s'; then
  ss -ltnp | grep -E ':(80|443)\s' || true
  die "Something other than nginx is using port 80/443 (see above). Not changing anything — tell Claude what it is."
fi
if [ "$WEB" = apache ]; then
  die "Your existing site is served by Apache. This script sets up nginx and would clash with it. Not changing anything — tell Claude, and we'll add an Apache config instead."
fi
echo "Web server: ${WEB:-none yet (will install nginx)}"

MYIP=$(curl -fsS4 https://api.ipify.org || true)
DNSIP=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)
echo "This server: ${MYIP:-?}   $DOMAIN points to: ${DNSIP:-nothing yet}"
if [ -z "$DNSIP" ] || [ "$DNSIP" != "$MYIP" ]; then
  warn "$DOMAIN doesn't point here yet. Add a DNS A record: ${DOMAIN%%.*} → ${MYIP:-this server IP}."
  warn "Setup continues, but the HTTPS certificate step will fail until DNS is in place (just run this script again)."
fi

# --- 2. Packages ------------------------------------------------------------
say "Installing packages (PHP $PHP_V, Node $NODE_MAJOR, nginx, certbot)"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq ca-certificates curl git unzip sqlite3 acl gnupg lsb-release >/dev/null
if ! apt-cache show "php${PHP_V}-fpm" >/dev/null 2>&1; then
  if [ "$ID" = ubuntu ]; then
    apt-get install -y -qq software-properties-common >/dev/null
    add-apt-repository -y ppa:ondrej/php >/dev/null
  else
    curl -fsSL https://packages.sury.org/php/apt.gpg -o /usr/share/keyrings/sury-php.gpg
    echo "deb [signed-by=/usr/share/keyrings/sury-php.gpg] https://packages.sury.org/php/ ${VERSION_CODENAME} main" > /etc/apt/sources.list.d/sury-php.list
  fi
  apt-get update -qq
fi
apt-get install -y -qq "php${PHP_V}-fpm" "php${PHP_V}-cli" "php${PHP_V}-sqlite3" "php${PHP_V}-mbstring" \
  "php${PHP_V}-xml" "php${PHP_V}-curl" "php${PHP_V}-zip" "php${PHP_V}-bcmath" "php${PHP_V}-intl" "php${PHP_V}-gd" >/dev/null
[ "$WEB" = nginx ] || apt-get install -y -qq nginx >/dev/null
apt-get install -y -qq certbot python3-certbot-nginx >/dev/null

if ! command -v composer >/dev/null; then
  EXPECTED=$(curl -fsSL https://composer.github.io/installer.sig)
  curl -fsSL https://getcomposer.org/installer -o /tmp/composer-setup.php
  [ "$(sha384sum /tmp/composer-setup.php | cut -d' ' -f1)" = "$EXPECTED" ] || die "Composer installer checksum mismatch."
  php /tmp/composer-setup.php --quiet --install-dir=/usr/local/bin --filename=composer
  rm -f /tmp/composer-setup.php
fi

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
echo "PHP $(php -r 'echo PHP_VERSION;'), Composer $(composer --version 2>/dev/null | awk '{print $3}'), Node $(node -v)"

# --- 3. App user + code -----------------------------------------------------
say "App user and code ($APP_DIR)"
id "$APP_USER" >/dev/null 2>&1 || adduser --system --group --shell /bin/bash --home "/home/$APP_USER" "$APP_USER"
mkdir -p "/home/$APP_USER" && chown "$APP_USER:$APP_USER" "/home/$APP_USER"
mkdir -p "$APP_DIR" && chown "$APP_USER:$APP_USER" "$APP_DIR"

KEY="/home/$APP_USER/.ssh/id_ed25519"
if [ ! -f "$KEY" ]; then
  sudo -u "$APP_USER" -H mkdir -p "/home/$APP_USER/.ssh"
  sudo -u "$APP_USER" -H ssh-keygen -q -t ed25519 -N '' -C "inventory@$(hostname)" -f "$KEY"
fi
sudo -u "$APP_USER" -H bash -c "ssh-keyscan -t ed25519 github.com 2>/dev/null >> ~/.ssh/known_hosts; sort -u -o ~/.ssh/known_hosts ~/.ssh/known_hosts"

if [ ! -d "$APP_DIR/.git" ]; then
  until sudo -u "$APP_USER" -H git ls-remote "$REPO" >/dev/null 2>&1; do
    echo
    echo "The server needs read access to the GitHub repository. Add this key on GitHub:"
    echo "  https://github.com/remmotech/inventory/settings/keys/new"
    echo "  Title: inventory server   Allow write access: NO"
    echo
    cat "$KEY.pub"
    echo
    read -rp "Press Enter once the key is added… " _
  done
  sudo -u "$APP_USER" -H git clone -q -b "$BRANCH" "$REPO" "$APP_DIR"
fi

# --- 4. .env ----------------------------------------------------------------
say "Configuration (.env)"
if [ ! -f "$APP_DIR/.env" ]; then
  as_app "cp .env.example .env"
  setenv() { # key value — replace or append
    if grep -qE "^#?\s*$1=" "$APP_DIR/.env"; then sed -i -E "s|^#?\s*$1=.*|$1=$2|" "$APP_DIR/.env"; else echo "$1=$2" >> "$APP_DIR/.env"; fi
  }
  setenv APP_ENV production
  setenv APP_DEBUG false
  setenv APP_URL "https://$DOMAIN"
  setenv DB_CONNECTION sqlite
  sed -i -E 's/^(DB_HOST|DB_PORT|DB_DATABASE|DB_USERNAME|DB_PASSWORD)=/# \1=/' "$APP_DIR/.env"
  setenv INVENTORY_ALLOW_REGISTRATION false
  setenv MAIL_MAILER log
  setenv LOG_LEVEL warning
  as_app "touch database/database.sqlite"
  NEW_ENV=1
fi
chmod 640 "$APP_DIR/.env"

# --- 5. Own PHP-FPM pool (runs as the app user; doesn't touch other sites) --
say "PHP-FPM pool"
cat > "/etc/php/${PHP_V}/fpm/pool.d/inventory.conf" <<CONF
[inventory]
user = $APP_USER
group = $APP_USER
listen = /run/php/inventory.sock
listen.owner = www-data
listen.group = www-data
pm = ondemand
pm.max_children = 8
pm.process_idle_timeout = 30s
php_admin_value[upload_max_filesize] = 50M
php_admin_value[post_max_size] = 60M
php_admin_value[memory_limit] = 256M
CONF
systemctl enable --now "php${PHP_V}-fpm" >/dev/null
systemctl reload "php${PHP_V}-fpm"

# --- 6. Install dependencies, build, migrate --------------------------------
say "Building the app"
as_app "composer install --no-dev --optimize-autoloader --no-interaction --quiet"
[ -n "${NEW_ENV:-}" ] && as_app "php artisan key:generate --force"
APP_USER="$APP_USER" APP_DIR="$APP_DIR" PHP_V="$PHP_V" bash "$APP_DIR/deploy/update.sh" --no-pull

# --- 7. nginx site ----------------------------------------------------------
say "nginx site for $DOMAIN"
SITE=/etc/nginx/sites-available/inventory
if [ ! -f "$SITE" ]; then
  sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__APP_DIR__|$APP_DIR|g" "$APP_DIR/deploy/nginx-inventory.conf" > "$SITE"
  ln -sf "$SITE" /etc/nginx/sites-enabled/inventory
fi
nginx -t
systemctl enable --now nginx >/dev/null
systemctl reload nginx

# --- 8. HTTPS ---------------------------------------------------------------
say "HTTPS certificate"
if [ -n "$DNSIP" ] && [ "$DNSIP" = "$MYIP" ]; then
  if [ -n "$LE_EMAIL" ]; then EM=(-m "$LE_EMAIL"); else EM=(--register-unsafely-without-email); fi
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --redirect "${EM[@]}" || warn "Certificate failed — check DNS and run the script again."
else
  warn "Skipped: DNS for $DOMAIN isn't pointing here yet. Run the script again once it is."
fi

# --- 9. Scheduler (daily alerts, syncs) -------------------------------------
say "Scheduler"
echo "* * * * * $APP_USER cd $APP_DIR && php artisan schedule:run >> /dev/null 2>&1" > /etc/cron.d/inventory
chmod 644 /etc/cron.d/inventory

# --- Done -------------------------------------------------------------------
say "Done"
echo "App:     https://$DOMAIN"
echo "Login:   sudo -u $APP_USER -H bash -c 'cd $APP_DIR && php artisan user:create'"
echo "Update:  sudo bash $APP_DIR/deploy/update.sh"
echo "Logs:    $APP_DIR/storage/logs/laravel.log"
