# Inventory

Inventory management with smart-tracker battery alerts.
Laravel 13 · React 19 · Inertia · MySQL · Tailwind / shadcn UI.

**What it does now**

- **Items** — name, SKU, category, location, quantity, status, serial, purchase info, **up to 5 photos** (first one is the cover; pick from camera, gallery or the photos found online), notes, printable QR label, quick +/- stock buttons.
- **Locations** (nested: Warehouse › Shelf A › Box 3) and **Categories** (with colours).
- **Trackers** (AirTag, Tile, SmartTag…) — log the day you opened each battery, set its expected life, and see a countdown. "New battery" restarts it and keeps a history.
- **Alerts** — a daily check flags batteries that are _due soon_ or _overdue_, and items at or below their low-stock level. Shown in the app (bell in the sidebar) and sent by email.
- **Dashboard** with everything that needs attention.

- **Scan to add** (made for phones) — tap the round **Scan** button, point the camera at a barcode or QR code, and the app looks the product up online and fills in the item form for you to check. Scanning something you already have finds it, with a one-tap **+1 to stock**.

- **Rentals** — record what's out, who has it and the date it must be back. You get an alert 2 days before (configurable), and once it's late an alert **every day until you tap _Mark returned_**. While anything is late, a red count stays on **Rentals** in the menu and the late rentals sit at the top of the dashboard. Renting out sets the item to _Rented_; returning it sets it back to _Available_. You can't rent out more units than are on the shelf.

- **SmartTag sync (SmartThings)** — on **Trackers**, tap **Connect SmartThings** and paste a token from [account.smartthings.com/tokens](https://account.smartthings.com/tokens) (tick _Devices → See all devices_, and _Locations → See all locations_ to show your home's name). Every SmartTag on the account gets the battery level it last reported and when a phone last saw it; tags you don't have yet are added. The token is stored encrypted until it expires (24 hours for new tokens — you confirm the time when pasting), and while it's valid the app re-syncs every hour and **Sync now** works without pasting again. A banner shows the connection, home name, how many trackers are linked and when the token expires.
    - **Stay connected (sign in with SmartThings):** instead of pasting a 24-hour token, tap **Sign in with SmartThings** once. The server then renews access by itself and keeps syncing every hour. Free one-time setup — see “SmartThings sign-in” under server setup.
    - **Battery status** says where it comes from: **Synced** (the tag reported it recently), **Predicted** (counting down from an older tag reading — readings are kept, so this keeps working after the token expires) or **Estimate** (from the opened date only). SmartThings is the source of truth: a recent tag reading always beats the opened date you enter (e.g. if the tag says Low, it stays Low even if you enter today as the opened date, until the tag reports again). With an opened date before the reading, the prediction measures how fast that tag actually uses battery. Tags report a level (High/Medium/Low/Very low), not a percentage. Coin cells drop fast at the end, so once a tag says **Low** the app expects about 30 days left and shows it as due soon, and **Very low** about 7 days, shown as replace now (`INVENTORY_TRACKER_DAYS_LEFT_LOW` / `_VERY_LOW`). Galaxy SmartTags default to Samsung's 500-day battery life; pick 700 days on the tracker if it's in Power Saving Mode (SmartThings doesn't report the mode).
    - **Where it is**: on an item in inventory, on an item that's out on rental, or a spare.
    - **Archive** a tracker to hide it from the list, dashboard and alerts; **Restore** brings it back.
    - Your own label, item and notes are never overwritten by a sync. (A permanent automatic connection needs SmartThings' paid Developer Plan.)

- **Duplicates** — when you add an item whose name matches one you already have, the form says so and offers **Add N to it instead** (which also saves the barcode you scanned on that item, so either barcode finds it next time). An item's page flags items with the same name, and **Merge duplicate** folds another item into it: quantities add up and its photos, barcodes, trackers, rentals and sales move over. Items can have extra barcodes (boxes often carry several).

- **Item types** — every item is **Internal** (our own stock: just edit quantity), **Rentable** (can be rented out) or **Sellable** (can be sold to a customer). Only the matching buttons show up on the item, in the scan result and in the item pickers.

- **Selling** — tap **Sell** on a sellable item. Enter the seller's price (before tax) and whether you bought it tax-exempt; the app adds the 13% markup and tells you what to put on the invoice:
    - **Bought tax-exempt** → invoice price = cost + 13%, on a **taxable** invoice (tax gets added on top).
    - **Seller charged tax** → your real cost = price + tax, then + 13%, on a **non-taxable** invoice (tax already inside).
    - Markup and tax rate are prefilled from `INVENTORY_MARKUP_PERCENT` / `INVENTORY_SALES_TAX_PERCENT` and can be changed per sale. Selling takes the units out of stock; **Undo** puts them back.

- **Customers** — one list with tabs **All / Autotask / Added here**. Pick a customer when selling or renting, or just type a new name and it's added. Each customer page shows what they have out, their sales and their charges, with buttons to **Sell**, **Rent out** or **Add a charge**, and **Bill** for returned rentals.

- **Autotask (optional)** — brings in your Autotask companies as customers (daily, or **Sync Autotask** on the Customers page) and can post each charge to the customer's **contract** or a **ticket**. Every charge is always saved in this app first. If the customer was added here, Autotask isn't set up, or Autotask says no, the charge stays here — failed ones are marked **Not sent** with the reason and a **Retry** button, and the red count on **Customers** in the menu tells you there's something to fix.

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

## Scanning products (phone)

1. Open the app on your phone (see below for the address) and log in.
2. Tap the round **Scan** button (bottom-right), or **Scan** in the menu.
3. Point the camera at the barcode or QR code. It reads automatically and vibrates.
4. What happens next:
    - **Already in your inventory** → _Add 1 to stock_ or _Open item_.
    - **Found online** → you see the name, brand, photo and category → _Review & add_ opens the item form already filled in. Check it, pick a location, save. The photo is downloaded with the item.
    - **Not found** → _Add item_ opens the form with the code filled in; type the rest.
5. Inside the item form there's also a **Scan** button next to the barcode field — it fills any empty fields.

The sun/moon button in the top-right switches between **light**, **dark** and **auto** (follows your phone or PC).

Where the details come from, in order: your own items → **UPCitemdb** (free, 100 lookups a day, no sign-up) → **Open Food Facts** → **Open Products Facts**. QR codes that hold a web link use that page's title, description and picture. Every result is remembered for a week, so scanning the same product again doesn't use up the daily lookups. With a paid UPCitemdb plan, put `UPCITEMDB_KEY=...` in `.env`.

No camera? **Take photo** reads the code from a picture, and **Type code** accepts typing or a USB / Bluetooth barcode scanner (they type the code and press Enter).

### Opening it on your phone

The live camera only works on an **https** address (a phone-browser rule).

- **GitHub Codespaces (easiest):** in VS Code's **Ports** tab, right-click port 8000 → _Copy Local Address_ — that https link works on your phone. Either sign in to GitHub on the phone when asked, or right-click → _Port Visibility → Public_ (anyone with the link can then reach the login page).
- **Your PC on Wi-Fi:** run `php artisan serve --host=0.0.0.0` and `npm run build`, then open `http://<your-PC's-IP>:8000` on the phone. This is http, so the live camera is blocked — **Take photo** still works.
- **On the VPS** with an https domain, everything works.

After pulling this update, run `php artisan migrate` (adds barcode, brand and model to items) and `npm install`.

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

## Notes for later

- [SmartTag locations via SmartThings Find](docs/notes/smartthings-find-locations.md): researched and parked; covers the risks and how we'd build it safely.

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
| Selling maths                              | `app/Support/SalePricing.php` (same as `components/inventory/pricing.ts`)           |
| Autotask API, sync and charge posting      | `app/Services/Autotask/`                                                            |

### Putting it on a server (Linode / any Ubuntu or Debian VPS)

The app gets its own subdomain (e.g. `inventory.shiyaswebsite.com`), its own web-server site (nginx or Apache, whichever the server already runs), its own PHP-FPM pool and Linux user, so other sites on the server are left alone. It uses the server's PHP if it's 8.3+; otherwise it adds PHP 8.4 alongside without changing the server's default `php`.

1. **DNS:** add an **A record** for the subdomain (e.g. `inventory`) pointing to the server's IP.
2. **On the server**, as root — either clone the repo where the app should live and run `sudo DOMAIN=… bash deploy/linode-setup.sh` from inside it, or copy just the script over and run it:
    ```bash
    # copy deploy/linode-setup.sh to the server first, e.g. from your PC: scp deploy/linode-setup.sh root@SERVER_IP:
    sudo DOMAIN=inventory.shiyaswebsite.com LE_EMAIL=you@example.com bash linode-setup.sh
    ```
    It checks the server and shows what it found before changing anything (it stops if something other than nginx/Apache owns the web ports), adds what's missing (PHP extensions, Node 22, certbot), shows an SSH key to add as a **read-only Deploy key** on GitHub, then builds the app, gets an HTTPS certificate and sets up the scheduler. Run it again any time; finished steps are skipped.
3. **Create your login:** `sudo bash /var/www/inventory/deploy/artisan.sh user:create --admin`. After that, admins add and manage people in the app under **Users** (sidebar). Public sign-up is off on the server (`INVENTORY_ALLOW_REGISTRATION=false`); add other people the same way.
4. **Updates later:** `sudo bash /var/www/inventory/deploy/update.sh`.

To bring your Codespace data along, copy `database/database.sqlite` and `storage/app/public/` from the Codespace into `/var/www/inventory/` (owned by the `inventory` user) before or after setup.

### Android app (APK)

The Android app is a thin shell that opens this server, so every change to the app's pages and data shows up on phones straight away — no reinstall. Only changes to the shell itself (rare) need a new APK, and the app offers those itself.

**Build it** (GitHub does this, no Android tools needed): change the version in `android/version` (e.g. `1.0.1`) and push — GitHub builds it. Or GitHub → **Actions → Android APK → Run workflow** (once this is on the default branch) and enter the server address phones should open (must be `https://`). If you leave it empty it uses the repository variable `ANDROID_SERVER_URL`, or else the address in `android/server-url`. Pushing a tag like `android-v1.0.1` also builds it. When it finishes, the APK is attached to a GitHub Release.

**Publish it on the server** (so phones can download it and get “App update available”):

```bash
php artisan android:publish                 # newest Android release (GitHub API; Codespaces have the token already, on a server set ANDROID_GITHUB_TOKEN)
php artisan android:publish path/to/app.apk --build=12 --app-version=1.0.5
```

**Install on a phone:** Settings → **Android app** shows a QR code / download link. Allow installing from the browser once, open the app, log in, allow the camera when scanning.

**Signing key:** for a new APK to install over an older one, every build must be signed with the same key. Add these repository secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. Without them the workflow makes a _test_ build (works, but can't be updated in place). Keep a backup of the keystore — if it's lost, phones have to uninstall and reinstall.

**On a Codespace:** phones can only reach it while it's running and with port 8000 set to **Public** (Ports tab → right-click → Port visibility → Public). For everyday use, point the app at the VPS.

The dashboard refreshes itself every minute, and any page refreshes when you come back to the app after a while.

### App updates install themselves (Android 1.2.0+)

From version 1.2.0 the app updates itself: when the server has a newer build it downloads
it, checks its SHA-256 fingerprint and installs it, with no browser and (Android 12+) no
Update/Open taps. Each phone allows it once (the app shows an **Allow** button for Android's
"Install unknown apps" switch). The app closes for a moment while it updates; open it again.
Older versions (1.0.x–1.1.x) still download in the browser, once, to get to 1.2.0.

The icon is made by `resources/icon/make-icons.py` (Remmo coral #F07569, outlined R).

**From 1.2.2 updates happen in the background.** From 1.2.4 the app also checks every few hours while it is closed (Android WorkManager) and updates itself quietly; ticking "New Android app version" adds a small "Updated" notification. The app downloads a new version while you keep
working (a small progress bar you can hide), then installs it once the app has been in the
background for a minute, so you never see it close. Or tap **Restart now**: a full-screen
"Updating…" screen, then the app reopens by itself (if Android doesn't allow that, tap the
"updated" notification). After an update the app says "Updated to version …".

### Push notifications (Android app)

The daily alerts (rentals, tracker batteries, low stock) can pop up on phones that have the
Android app, even when it's closed. **Admin → Push** chooses which alert types are pushed,
lists the phones, and sends test pushes.

One-time setup (free, about 10 minutes), using Google Firebase:

1. Go to https://console.firebase.google.com → **Create a project** (e.g. "Remmo Inventory";
   Google Analytics not needed).
2. **Add app → Android**, package name `com.remmotech.inventory` → **Register app** →
   **Download google-services.json**. Skip the remaining steps of that wizard.
3. **For the app (GitHub):** open `google-services.json` in Notepad, copy everything, and
   paste it as the repository secret `GOOGLE_SERVICES_JSON_BASE64` (Settings → Secrets and
   variables → Actions). A base64-encoded copy of the file works too.
   The next APK build includes push. Without the secret, APKs build as before, without push.
4. **For the server:** Firebase → ⚙ **Project settings → Service accounts → Generate new
   private key**. Upload that JSON file (WinSCP) to `/etc/inventory/` as
   `firebase-service-account.json`, then on the server:

    ```bash
    sudo chown root:inventory /etc/inventory /etc/inventory/firebase-service-account.json
    sudo chmod 750 /etc/inventory && sudo chmod 640 /etc/inventory/firebase-service-account.json
    ```

    and in `.env`: `FIREBASE_CREDENTIALS=/etc/inventory/firebase-service-account.json`.
    This file is a password for sending pushes: never commit it or email it around.

5. Install the new APK, log in, tap **Allow** when asked about notifications, then use
   **Admin → Push → Send to my phone**.

### Email (alerts, password resets)

Any SMTP service works; this server uses Mailtrap with the verified sending domain
`inventory.shiyaswebsite.com`. In the server's `.env`:

```
MAIL_MAILER=smtp
MAIL_HOST=live.smtp.mailtrap.io
MAIL_PORT=587
MAIL_USERNAME=api
MAIL_PASSWORD=<Mailtrap token with Admin on the sending domain only>
MAIL_FROM_ADDRESS="alerts@inventory.shiyaswebsite.com"
MAIL_FROM_NAME="Remmo Inventory"
INVENTORY_ALERTS_MAIL=true
```

then `sudo bash deploy/artisan.sh optimize`. Each user chooses which alert emails they get in
**Settings → Notifications** (none by default) and can send themselves a test email there.
"Forgot password" on the login page uses the same settings.

### SmartThings sign-in (stays connected)

Free. Pasted SmartThings tokens only last 24 hours; with this, you sign in once and the
server renews access itself (the hourly sync keeps it alive; SmartThings ends a sign-in
only if it goes unused for about 29 days, or if you remove it in SmartThings).

1. On your PC (needs Node.js): `npm install -g @smartthings/cli`
2. Run `smartthings apps:create`. It opens a browser to log in with your Samsung account
   the first time. Answer:
    - type: **OAuth-In App**
    - name: e.g. `Remmo Inventory`, any description, no icon, **no target URL**
    - scopes: **r:devices:\*** and **r:locations:\***
    - redirect URI: `https://inventory.shiyaswebsite.com/trackers/smartthings/callback`
3. It prints an **OAuth Client Id** and **Client Secret** (the secret is shown only once).
   Put them in the server's `.env`, then `sudo bash deploy/artisan.sh optimize`:

    ```
    SMARTTHINGS_CLIENT_ID=...
    SMARTTHINGS_CLIENT_SECRET=...
    ```

4. On a computer, open **Trackers → Sign in with SmartThings**, log in with the Samsung
   account that has the tags shared with it, and tap **Allow**. (Do this in a computer
   browser, not inside the Android app.)

The tokens are stored encrypted and only sent to api.smartthings.com. **Disconnect** on the
Trackers page forgets them. Clearing the app's cache (`php artisan cache:clear`) also forgets
them, so you'd sign in again.

### Tag locations: SmartThings Find (unofficial, admins)

The official SmartThings API never gives SmartTag locations. **Trackers → Connect SmartThings
Find** gets them from SmartThings Find instead, free, and stays connected (renews itself;
updates every hour with the regular sync). It also gives battery / last seen, so a pasted
token isn't needed while it's connected.

**Unofficial:** it signs in the way Samsung's own app does (based on the MIT-licensed Home
Assistant add-on github.com/PixelShober/HA-SmartThings-Find). Samsung can block it any time
and it's against their terms, so:

- Use a **separate Samsung account** that only has the work tags shared with it (SmartThings
  → the tag's location → Invite member; and share the tag in SmartThings Find so the account
  may see where it is). Don't sign that account in on any phone or watch.
- The app keeps only that account's SmartThings token (encrypted); the master sign-in token
  is discarded right after sign-in. It only asks Find for the locations of tags already in
  the app, read-only: no ringing, no phones, no "active mode" (no extra tag battery use).
- **Connect** (on a computer): F12 → Network → tick Preserve log → **Open Samsung sign-in** →
  log in with the separate account → copy the `ms-app://…` address from the Network tab or
  Console → paste it → **Connect**.
- To fully revoke: **Disconnect** on Trackers, and sign that account out of the SmartThings
  app session under Samsung account → Security → Devices.

If it breaks, nothing else is affected: trackers keep their last location and work from the
official API as before.

### Connecting Autotask

1. In Autotask: **Admin → Resources (Users) → New → API User**. Give it a security level that can read Companies, Contracts and Tickets and add Contract/Ticket charges. Note the username, secret and the **tracking identifier** (integration code).
2. In `.env` add `AUTOTASK_USERNAME`, `AUTOTASK_SECRET`, `AUTOTASK_INTEGRATION_CODE` (see `.env.example`). Don't commit these.
3. Open **Settings → Autotask → Test connection**. It lists your billing codes (Material Cost Codes) and the charge/cost type values. Put a taxable and a non-taxable billing code ID in `AUTOTASK_BILLING_CODE_TAXABLE` / `AUTOTASK_BILLING_CODE_NONTAXABLE`, and check `AUTOTASK_CHARGE_TYPE` / `AUTOTASK_COST_TYPE`.
4. Run `php artisan config:clear` and tap **Sync customers now** (or `php artisan autotask:sync`; it also runs daily at 06:15).

Customers that come from Autotask are read-only here apart from your notes — change names and contacts in Autotask. Companies that disappear or go inactive in Autotask are marked inactive here (their history stays).

### How rental alerts work

- **Due soon** = due back within `INVENTORY_RENTAL_WARN_DAYS` days (default 2), including the due day itself → one alert.
- **Overdue** = the due date has passed and it isn't marked returned → an alert that day, then again every `INVENTORY_RENTAL_REPEAT_DAYS` days (default 1 = daily) until it's returned.
- Changing a rental's due date restarts its alerts. _Reopen_ undoes an accidental _Mark returned_.

### How the battery countdown works

- **Due date** = date opened + expected life (default 365 days).
- **Due soon** starts _warn days_ before that (default 30).
- You get one alert when a battery becomes _due soon_, one when it becomes _overdue_, then a reminder every 7 days until you log a new battery.
- Low-stock alerts fire once, then reset when the quantity goes back above the minimum.

Built on the official [Laravel React starter kit](https://github.com/laravel/react-starter-kit) (MIT).
