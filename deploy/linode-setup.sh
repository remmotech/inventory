#!/usr/bin/env bash
# One-time setup of the inventory app on an Ubuntu/Debian server (e.g. a Linode).
# Leaves existing websites alone: the app gets its own subdomain, its own
# web-server site (nginx or Apache — whichever the server already uses), its
# own PHP-FPM pool and its own Linux user.
#
#   sudo DOMAIN=inventory.shiyaswebsite.com LE_EMAIL=you@example.com bash linode-setup.sh
#   Or clone the repo where you want the app and run it from there:
#   sudo DOMAIN=inventory.shiyaswebsite.com bash deploy/linode-setup.sh
#
# Uses the PHP already on the server if it's 8.3 or newer. Otherwise it adds
# PHP 8.4 alongside, without changing the server's default `php`.
# Safe to run again: steps that are already done are skipped.
set -euo pipefail

DOMAIN="${DOMAIN:-inventory.shiyaswebsite.com}"
LE_EMAIL="${LE_EMAIL:-}"
REPO="${REPO:-git@github.com:remmotech/inventory.git}"
BRANCH="${BRANCH:-scan-to-add}"
APP_USER="${APP_USER:-inventory}"
# Run from inside a clone of the repo (deploy/linode-setup.sh) and it installs right there.
SELF_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." 2>/dev/null && pwd || true)
if [ -z "${APP_DIR:-}" ] && [ -f "$SELF_DIR/artisan" ] && [ -d "$SELF_DIR/.git" ]; then APP_DIR="$SELF_DIR"; fi
APP_DIR="${APP_DIR:-/var/www/inventory}"
NEW_PHP="${NEW_PHP:-8.4}"   # only used if the server's PHP is older than 8.3
NODE_MAJOR=22

say()  { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m!! %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31mXX %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Run with sudo (as root)."
. /etc/os-release
case "${ID:-}" in ubuntu|debian) ;; *) die "This script supports Ubuntu and Debian (found: ${PRETTY_NAME:-unknown})." ;; esac
export DEBIAN_FRONTEND=noninteractive

# --- 1. Look before touching anything ----------------------------------------
say "Checking the server"
PORTS=$(ss -ltnp 2>/dev/null | grep -E ':(80|443)\s' || true)
if   echo "$PORTS" | grep -q apache2; then WEB=apache
elif echo "$PORTS" | grep -q nginx;   then WEB=nginx
elif [ -n "$PORTS" ]; then
  echo "$PORTS"
  die "Something other than nginx or Apache is using port 80/443 (see above). Nothing was changed — send this output to Claude."
else WEB=""
fi
echo "Web server: ${WEB:-none yet (nginx will be installed)}"
echo "App folder: $APP_DIR"

# PHP already on the server?
OLD_PHP=""
if command -v php >/dev/null; then
  OLD_PHP=$(php -r 'echo PHP_MAJOR_VERSION.".".PHP_MINOR_VERSION;')
  echo "PHP on the server: $OLD_PHP ($(command -v php))"
fi
if [ -n "$OLD_PHP" ] && php -r 'exit(version_compare(PHP_VERSION, "8.3", ">=") ? 0 : 1);'; then
  PHP_V="$OLD_PHP"; echo "→ The app will use PHP $PHP_V."
else
  PHP_V="$NEW_PHP"; echo "→ The app will use PHP $PHP_V (added alongside; your default php stays as it is)."
fi
PHP_BIN="/usr/bin/php$PHP_V"

MYIP=$(curl -fsS4 https://api.ipify.org || true)
DNSIP=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}' || true)
echo "This server: ${MYIP:-?}   $DOMAIN points to: ${DNSIP:-nothing yet}"
if [ -z "$DNSIP" ] || [ "$DNSIP" != "$MYIP" ]; then
  warn "$DOMAIN doesn't point here yet. Add a DNS A record: ${DOMAIN%%.*} -> ${MYIP:-this server IP}."
  warn "Setup continues; the HTTPS step is skipped until DNS is in place (then just run this script again)."
fi

read -rp "Continue? [Y/n] " ok; case "${ok:-y}" in [Yy]*) ;; *) die "Stopped. Nothing was changed." ;; esac

# --- 2. Packages ------------------------------------------------------------
say "Installing what's missing"
apt-get update -qq
apt-get install -y -qq ca-certificates curl git unzip sqlite3 acl gnupg >/dev/null

PREV_PHP_ALT=$(readlink -f /usr/bin/php 2>/dev/null || true)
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
apt-cache show "php${PHP_V}-fpm" >/dev/null 2>&1 || die "Can't find php${PHP_V} packages. If your PHP was installed another way (e.g. compiled or a control panel), send this to Claude."
apt-get install -y -qq "php${PHP_V}-fpm" "php${PHP_V}-cli" "php${PHP_V}-sqlite3" "php${PHP_V}-mbstring" \
  "php${PHP_V}-xml" "php${PHP_V}-curl" "php${PHP_V}-zip" "php${PHP_V}-bcmath" "php${PHP_V}-intl" "php${PHP_V}-gd" >/dev/null

# Installing a newer PHP can switch the server's default `php`; put it back.
if [ -n "$PREV_PHP_ALT" ] && [ -x "$PREV_PHP_ALT" ] && [ "$(readlink -f /usr/bin/php)" != "$PREV_PHP_ALT" ]; then
  update-alternatives --set php "$PREV_PHP_ALT" >/dev/null 2>&1 || true
  echo "Kept the server's default php: $PREV_PHP_ALT"
fi

if [ -z "$WEB" ]; then apt-get install -y -qq nginx >/dev/null; WEB=nginx; fi
if [ "$WEB" = nginx ]; then apt-get install -y -qq certbot python3-certbot-nginx >/dev/null
else apt-get install -y -qq certbot python3-certbot-apache >/dev/null; fi

if ! command -v composer >/dev/null; then
  EXPECTED=$(curl -fsSL https://composer.github.io/installer.sig)
  curl -fsSL https://getcomposer.org/installer -o /tmp/composer-setup.php
  [ "$(sha384sum /tmp/composer-setup.php | cut -d' ' -f1)" = "$EXPECTED" ] || die "Composer installer checksum mismatch."
  "$PHP_BIN" /tmp/composer-setup.php --quiet --install-dir=/usr/local/bin --filename=composer
  rm -f /tmp/composer-setup.php
fi

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt "$NODE_MAJOR" ]; then
  if command -v node >/dev/null; then warn "Upgrading Node $(node -v) to $NODE_MAJOR (used only to build pages)."; fi
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
echo "App PHP $("$PHP_BIN" -r 'echo PHP_VERSION;'), Composer $("$PHP_BIN" /usr/local/bin/composer --version 2>/dev/null | awk '{print $3}'), Node $(node -v)"

# --- 3. App user + code -----------------------------------------------------
say "App user and code ($APP_DIR)"
id "$APP_USER" >/dev/null 2>&1 || adduser --system --group --shell /bin/bash --home "/home/$APP_USER" "$APP_USER"
mkdir -p "/home/$APP_USER/bin" "$APP_DIR"
# Inside the app, `php` means the app's PHP version (for composer, artisan and the page build).
ln -sf "$PHP_BIN" "/home/$APP_USER/bin/php"
chown -R "$APP_USER:$APP_USER" "/home/$APP_USER" "$APP_DIR"

# Remember the settings for deploy/update.sh.
cat > /etc/inventory-deploy.env <<CONF
APP_USER=$APP_USER
APP_DIR=$APP_DIR
PHP_V=$PHP_V
WEB=$WEB
DOMAIN=$DOMAIN
CONF
as_app() { sudo -u "$APP_USER" -H bash -c "export PATH=/home/$APP_USER/bin:\$PATH; cd '$APP_DIR' && $*"; }

if [ -d "$APP_DIR/.git" ]; then
  echo "The app's code is already here ($(git -C "$APP_DIR" log --oneline -1 2>/dev/null || echo 'git checkout'))."
else
  if [ -n "$(ls -A "$APP_DIR" 2>/dev/null)" ]; then
    ASIDE="${APP_DIR%/}.before-app-$(date +%Y%m%d-%H%M%S)"
    echo "$APP_DIR already has files in it:"; ls -A "$APP_DIR" | sed 's/^/   /'
    read -rp "Move them to $ASIDE so the app can go here? [Y/n] " ok
    case "${ok:-y}" in [Yy]*) ;; *) die "Stopped. Empty $APP_DIR or choose another APP_DIR." ;; esac
    mkdir -p "$ASIDE" && shopt -s dotglob && mv "$APP_DIR"/* "$ASIDE"/ && shopt -u dotglob
    echo "Moved to $ASIDE"
  fi

  # Read-only GitHub access for the server (a Deploy key), kept in root's ~/.ssh.
  KEY=/root/.ssh/inventory_deploy_key
  [ -f "$KEY" ] || ssh-keygen -q -t ed25519 -N '' -C "inventory@$(hostname)" -f "$KEY"
  mkdir -p /root/.ssh && touch /root/.ssh/known_hosts
  ssh-keyscan -t ed25519 github.com 2>/dev/null >> /root/.ssh/known_hosts; sort -u -o /root/.ssh/known_hosts /root/.ssh/known_hosts
  export GIT_SSH_COMMAND="ssh -i $KEY -o IdentitiesOnly=yes"
  until git ls-remote "$REPO" >/dev/null 2>&1; do
    echo
    echo "The server needs read access to the GitHub repository. Add this key on GitHub:"
    echo "  https://github.com/remmotech/inventory/settings/keys/new"
    echo "  Title: inventory server      Allow write access: leave OFF"
    echo
    cat "$KEY.pub"
    echo
    read -rp "Press Enter once the key is added... " _
  done
  git clone -q -b "$BRANCH" "$REPO" "$APP_DIR"
  git -C "$APP_DIR" config core.sshCommand "$GIT_SSH_COMMAND"
  unset GIT_SSH_COMMAND
fi
# root runs git (pull) on files owned by the app user.
git config --global --get-all safe.directory | grep -qx "$APP_DIR" || git config --global --add safe.directory "$APP_DIR"
chown -R "$APP_USER:$APP_USER" "$APP_DIR"

# --- 4. .env ----------------------------------------------------------------
say "Configuration (.env)"
NEW_ENV=""
if [ ! -f "$APP_DIR/.env" ]; then
  as_app "cp .env.example .env"
  setenv() { # replace or append KEY=VALUE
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

# --- 5. Own PHP-FPM pool (runs as the app user; other sites untouched) ------
say "PHP-FPM pool for the app"
WEB_USER=www-data
cat > "/etc/php/${PHP_V}/fpm/pool.d/inventory.conf" <<CONF
[inventory]
user = $APP_USER
group = $APP_USER
listen = /run/php/inventory.sock
listen.owner = $WEB_USER
listen.group = $WEB_USER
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
as_app "php /usr/local/bin/composer install --no-dev --optimize-autoloader --no-interaction --quiet"
if [ -n "$NEW_ENV" ]; then as_app "php artisan key:generate --force"; fi
bash "$APP_DIR/deploy/update.sh" --no-pull

# --- 7. Web server site ------------------------------------------------------
say "Web site for $DOMAIN ($WEB)"
if [ "$WEB" = nginx ]; then
  SITE=/etc/nginx/sites-available/inventory
  if [ ! -f "$SITE" ]; then
    sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__APP_DIR__|$APP_DIR|g" "$APP_DIR/deploy/nginx-inventory.conf" > "$SITE"
    ln -sf "$SITE" /etc/nginx/sites-enabled/inventory
  fi
  nginx -t
  systemctl enable --now nginx >/dev/null
  systemctl reload nginx
else
  a2enmod -q proxy_fcgi setenvif rewrite headers >/dev/null
  # What the app needs inside its <VirtualHost> (PHP via its own pool, uploads, headers).
  sed -e "s|__APP_DIR__|$APP_DIR|g" "$APP_DIR/deploy/apache-inventory-include.conf" > /etc/apache2/inventory-app.conf
  EXISTING=$(grep -lisE "^\s*Server(Name|Alias)\s+.*\b${DOMAIN//./\\.}\b" /etc/apache2/sites-enabled/* 2>/dev/null | xargs -r -n1 readlink -f | sort -u || true)
  if [ -n "$EXISTING" ]; then
    echo "Your site already has Apache settings for $DOMAIN:"; echo "$EXISTING" | sed 's/^/   /'
    echo "They'll be backed up and changed to: DocumentRoot $APP_DIR/public + the app's settings."
    read -rp "Change them? [Y/n] " ok; case "${ok:-y}" in [Yy]*) ;; *) die "Stopped before changing Apache." ;; esac
    STAMP=$(date +%Y%m%d-%H%M%S)
    BACKUPS=()
    for f in $EXISTING; do
      cp -p "$f" "$f.bak-$STAMP"; BACKUPS+=("$f")
      sed -i -E "s|^(\s*)DocumentRoot\s+.*|\1DocumentRoot $APP_DIR/public|I" "$f"
      grep -q "Include /etc/apache2/inventory-app.conf" "$f" \
        || sed -i -E "s|^(\s*)</VirtualHost>|\1    Include /etc/apache2/inventory-app.conf\n\1</VirtualHost>|I" "$f"
    done
    if ! apache2ctl configtest; then
      for f in "${BACKUPS[@]}"; do cp -p "$f.bak-$STAMP" "$f"; done
      die "Apache didn't accept the change, so the old settings were put back. Send the output above to Claude."
    fi
    echo "Backups: *.bak-$STAMP next to each file."
  else
    SITE=/etc/apache2/sites-available/inventory.conf
    if [ ! -f "$SITE" ]; then
      sed -e "s|__DOMAIN__|$DOMAIN|g" -e "s|__APP_DIR__|$APP_DIR|g" "$APP_DIR/deploy/apache-inventory.conf" > "$SITE"
    fi
    a2ensite -q inventory >/dev/null
    apache2ctl configtest
  fi
  systemctl reload apache2
fi

# --- 8. HTTPS ---------------------------------------------------------------
say "HTTPS certificate"
if [ -d "/etc/letsencrypt/live/$DOMAIN" ]; then
  echo "Already have a certificate for $DOMAIN — nothing to do."
elif [ -n "$DNSIP" ] && [ "$DNSIP" = "$MYIP" ]; then
  if [ -n "$LE_EMAIL" ]; then EM=(-m "$LE_EMAIL"); else EM=(--register-unsafely-without-email); fi
  certbot "--$WEB" -d "$DOMAIN" --non-interactive --agree-tos --redirect "${EM[@]}" \
    || warn "Certificate failed — check DNS and run the script again."
else
  warn "Skipped: DNS for $DOMAIN isn't pointing here yet. Run the script again once it is."
fi

# --- 9. Scheduler (daily alerts, syncs) -------------------------------------
say "Scheduler"
echo "* * * * * $APP_USER cd $APP_DIR && $PHP_BIN artisan schedule:run >> /dev/null 2>&1" > /etc/cron.d/inventory
chmod 644 /etc/cron.d/inventory

say "Done"
echo "App:     https://$DOMAIN"
echo "Login:   sudo bash $APP_DIR/deploy/artisan.sh user:create"
echo "Update:  sudo bash $APP_DIR/deploy/update.sh"
echo "Logs:    $APP_DIR/storage/logs/laravel.log"
