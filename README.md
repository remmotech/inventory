# Inventory

Inventory management with smart-tracker battery alerts.
Laravel 13 · React 19 · Inertia · MySQL · Tailwind / shadcn UI.

**What it does now**

- **Items** — name, SKU, category, location, quantity, status, serial, purchase info, photo, notes, printable QR label, quick +/- stock buttons.
- **Locations** (nested: Warehouse › Shelf A › Box 3) and **Categories** (with colours).
- **Trackers** (AirTag, Tile, SmartTag…) — log the day you opened each battery, set its expected life, and see a countdown. "New battery" restarts it and keeps a history.
- **Alerts** — a daily check flags batteries that are _due soon_ or _overdue_, and items at or below their low-stock level. Shown in the app (bell in the sidebar) and sent by email.
- **Dashboard** with everything that needs attention.

**Next phase:** rentals (customers, bookings, due-back dates, overdue alerts).

---

## Run it on your Windows PC

### 1. One-time installs

1. **Laravel Herd** (free) — https://herd.laravel.com → install, open it once. It gives you `php`, `composer`, `node` and `npm`.
2. **MySQL Community Server** — https://dev.mysql.com/downloads/installer/ → "Server only", remember the root password.
   _(Skipping MySQL for now? See "Use SQLite instead" below.)_

### 2. First-time setup

Open **PowerShell** in this folder (`Desktop\code\inventory`) and run:

```powershell
composer install
copy .env.example .env
php artisan key:generate
```

Open `.env` in a text editor and set:

```
DB_PASSWORD=your-mysql-root-password
APP_TIMEZONE=Europe/London        # change to your timezone
```

Then:

```powershell
php artisan migrate        # answer "yes" if it offers to create the "inventory" database
php artisan db:seed        # creates a login + sample data (optional but recommended)
php artisan storage:link   # so item photos display
npm install
```

### 3. Start it

```powershell
composer dev
```

Open **http://localhost:8000** and log in with:

- Email: `admin@example.com`
- Password: `password`

(Change these under Settings once you're in.)

Leave `composer dev` running while you use the app. `Ctrl+C` stops it.

### Test the alerts now

In a second PowerShell window:

```powershell
php artisan inventory:check-alerts --dry-run   # shows what would be sent
php artisan inventory:check-alerts             # sends them
```

Then look at **Alerts** in the sidebar. Emails go to `storage\logs\laravel.log` on your PC, because `MAIL_MAILER=log`.

To have it run automatically every day while testing, keep this running in a window:

```powershell
php artisan schedule:work
```

### Run the automated tests

```powershell
php artisan test
```

### Use SQLite instead of MySQL (zero install)

In `.env`, comment out the six `DB_*` lines and set `DB_CONNECTION=sqlite`, then:

```powershell
New-Item database\database.sqlite -ItemType File
php artisan migrate --seed
```

---

## Moving to a VPS later

- Point the web server (nginx/Apache) at the `public/` folder.
- Set `APP_ENV=production`, `APP_DEBUG=false`, `APP_URL=https://your-domain`.
- Build the frontend: `npm ci && npm run build`.
- `php artisan migrate --force`, `php artisan storage:link`, `php artisan optimize`.
- Add one cron line so the daily alert runs:
    ```
    * * * * * cd /path/to/inventory && php artisan schedule:run >> /dev/null 2>&1
    ```
- Real email: set `MAIL_MAILER=smtp` and your provider's `MAIL_*` details (Gmail, Brevo, Mailgun, etc.).

The same steps work on shared PHP hosting if it has SSH access, PHP 8.3+ and lets you add a cron job.

---

## Where things are (for adding features)

| What                                       | Where                                                                               |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| Database tables                            | `database/migrations/2026_12_14_*`                                                  |
| Models (battery maths is in `Tracker.php`) | `app/Models/`                                                                       |
| Pages' server logic                        | `app/Http/Controllers/`                                                             |
| Daily alert check                          | `app/Console/Commands/CheckInventoryAlerts.php` (scheduled in `routes/console.php`) |
| Alert email / in-app message               | `app/Notifications/InventoryAlert.php`                                              |
| Alert settings                             | `config/inventory.php` + `INVENTORY_*` in `.env`                                    |
| React pages                                | `resources/js/pages/`                                                               |
| Shared UI bits (badges, battery bar…)      | `resources/js/components/inventory/`                                                |
| Sidebar menu                               | `resources/js/components/app-sidebar.tsx`                                           |
| Routes                                     | `routes/web.php`                                                                    |
| Sample data                                | `database/seeders/DemoInventorySeeder.php`                                          |

### How the battery countdown works

- **Due date** = date opened + expected life (default 365 days).
- **Due soon** starts _warn days_ before that (default 30).
- You get one alert when a battery becomes _due soon_, one when it becomes _overdue_, then a reminder every 7 days until you log a new battery.
- Low-stock alerts fire once, then reset when the quantity goes back above the minimum.

Built on the official [Laravel React starter kit](https://github.com/laravel/react-starter-kit) (MIT).
