# Backups

Every night at 2:40 the app backs up:

- **the database**, as a consistent copy taken while the app is running;
- **every uploaded file** in `storage/app`: item photos, rental photos, chat files and voice notes. Chat files stay encrypted, as they already are.

They go into one `.tar.gz` file, which is **encrypted with AES-256** using `BACKUP_PASSWORD`. The file is then uploaded to S3-compatible storage. The newest 3 copies also stay on the server, in `storage/app/backups`.

**Admin → Storage → Backups** shows:

- when the last backup ran;
- whether it reached off-site storage;
- a **Back up now** button.

## Set it up (one time)

1. **Create a bucket** with any S3-compatible provider. Make it **private**. Two cheap options:
   - **Backblaze B2**: create a bucket, then an *Application Key* limited to that bucket. The endpoint is shown on the bucket, e.g. `https://s3.us-west-004.backblazeb2.com`, and the region is the middle part, `us-west-004`.
   - **Linode Object Storage**, on the same account as the server: create a bucket and an access key limited to that bucket. The endpoint looks like `https://us-east-1.linodeobjects.com`.

   For the best protection, also turn on the provider's *object lock* or *keep deleted versions* for about 30 days. Then not even a stolen key can wipe the backups.

2. **Add the settings to `.env` on the server.** Don't paste keys or the password into chat or email.

   ```
   BACKUP_PASSWORD=a-long-random-passphrase
   BACKUP_S3_ENDPOINT=https://s3.us-west-004.backblazeb2.com
   BACKUP_S3_REGION=us-west-004
   BACKUP_S3_BUCKET=remmo-backups
   BACKUP_S3_KEY=...
   BACKUP_S3_SECRET=...
   # optional
   BACKUP_S3_PREFIX=remmo-inventory
   BACKUP_KEEP_DAYS=30
   ```

   To make a strong password: `openssl rand -base64 32`.

   **Save `BACKUP_PASSWORD` somewhere safe that isn't the server**, such as a password manager. Without it, a backup cannot be opened.

3. **Apply the settings and test:**

   ```
   cd /var/www/shiyaswebsite.com/remmo/inventory
   sudo bash deploy/artisan.sh config:cache
   sudo bash deploy/artisan.sh backup:run
   ```

   It should end with "…and sent off-site". Admin → Storage should show a green "Safe" line.

## How long backups are kept

| Where | How many |
|---|---|
| Off-site, daily | every night for `BACKUP_KEEP_DAYS` (default 30) |
| Off-site, monthly | the backup from the 1st of each month, kept for a year |
| On the server | the newest 3 |

## Restore

1. **Download the backup** you want from the bucket, e.g. `remmo-inventory_2026-12-23_024000.tar.gz.enc`.

2. **Decrypt and unpack it** into an empty folder:

   ```
   mkdir restore && cd restore
   BACKUP_PASSWORD='the password' openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 \
     -pass env:BACKUP_PASSWORD -in ../remmo-inventory_2026-12-23_024000.tar.gz.enc | tar -xz
   ```

   This gives you `database.sqlite` and an `app/` folder.

3. **Put the files back on the server.**
   - First stop the web server and queue, or put the app in maintenance mode: `sudo bash deploy/artisan.sh down`.
   - Copy `database.sqlite` over the database file. That's `DB_DATABASE` in `.env`; also delete its `-wal` and `-shm` files if they exist.
   - Copy `app/` over the app's `storage/app`.
   - Fix the owners: `sudo chown -R www-data:www-data storage database`.
   - Bring the app back up: `sudo bash deploy/artisan.sh up`.

The same `.env`, especially `APP_KEY`, is needed. It encrypts chat files and some settings, so **keep a copy of `.env` in the same safe place as the backup password.**
