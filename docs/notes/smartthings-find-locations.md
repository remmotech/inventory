# Idea on hold: SmartTag locations via SmartThings Find

_Status: **built (Dec 21, 2026)** as an optional, admins-only feature — see `app/Services/SmartThings/FindConnection.php` and README “Tag locations: SmartThings Find”. Original notes below._

## Why we want it

The official SmartThings API gives SmartTag **battery level** and **last seen**, but never
**location**: the `geolocation` capability on tags is always `null`. Samsung treats tag
positions as privacy-sensitive and only shows them in SmartThings Find. The paid
SmartThings API Developer Plan ($4.99/month) is not expected to change that.

What the app does today instead (see `app/Services/SmartThings/TrackerSync.php`):

1. Tag's own position: asked every sync, always empty for SmartTags so far.
2. Position of the phone that last saw the tag: only if it reported within 1 hour of seeing it.
3. The SmartThings home and room the tag is assigned to.

## The option we looked at

Open-source (MIT) Home Assistant add-on "HA-SmartThings-Find", which reads the private
SmartThings Find website API (reverse-engineered, not supported by Samsung).

- Original: github.com/Vedeneb/HA-SmartThings-Find, archived Sep 2024. Logs in by QR code and
  keeps a `JSESSIONID` cookie that has to be renewed every few days.
- Fork with manual cookie paste (updated May 2026): git.jeena.net/jeena/HA-SmartThings-Find
- Fork with OAuth 2.0 + PKCE and self-renewing tokens: github.com/PixelShober/HA-SmartThings-Find.
  The login returns an `ms-app://` link, so it very likely uses the client ID of one of
  Samsung's own Windows apps (unconfirmed; check the source).

Provides location, battery and ring for everything in SmartThings Find: tags, phones,
tablets, watches and earbuds.

## Risks (why it's parked)

- **Can break any time.** Samsung's private API, or Samsung's own app login, can change or
  be blocked, and every copy of the add-on breaks at once.
- **The stored login token is powerful.** 2FA only protects signing in. Whoever has the token
  can use it without a password or 2FA until it expires or is revoked.
- **It isn't limited to tags.** Samsung doesn't enforce any limit, so a code change or a
  leaked token could likely show the **phones' locations** and all other Find devices,
  possibly including devices shared with the account. Lock/erase access is unconfirmed;
  check the source.
- **Terms of service.** Pretending to be Samsung's app and automating their private site
  could get the account flagged.

## If we pick this up again

1. Read the fork's source first and confirm: which client ID it uses, what the token can
   access (locations only, or also lock/erase), and how long tokens last.
2. Use a **separate Samsung account** that only has the work tags shared to it, so a token
   can never see personal phones.
3. Build it as an **optional, separate feature** that only reads tag locations, with the token
   stored encrypted. Nothing else in the app may depend on it; if it breaks, trackers keep
   working from the official API.
4. Know how to revoke: Samsung account → Security → signed-in devices / apps.

## Cost note

This goes through SmartThings Find, not the SmartThings API, so as far as we know it
isn't covered by the $4.99/month Developer Plan. It could give tags battery **and** location
without the plan, but only with the risks above, and Samsung could restrict it later.
The paid plan remains the supported way to get automatic battery/last-seen syncing.

## What was built (Dec 21, 2026)

Source of the fork reviewed first (commit 6069bb1, 2026-09-28). Findings: it uses Samsung's
own client IDs (sign-in `yfrtglt53o`, SmartThings app `6iado3s6jc`, Find `27zmg0v1oo`) and the
Windows app's `ms-app://` redirect, presents itself as a Pixel 8 Pro, keeps a master
`userauth_token` (can mint tokens for any client) plus Find and SmartThings refresh tokens,
polls every 2 minutes with "active mode" on for tags, and logs the PKCE verifier at debug level.

Our version keeps less: only the SmartThings (`iot.client`) token, encrypted in `settings`;
the master token is used once and dropped; the Find web token is never requested. It only
calls `/trackers/geolocation` for tags already in the app (by SmartThings device ID), through
the account's Find plugin (`installedapps/{id}/execute`), hourly. Pasted addresses may only
point at `*.samsung.com` / `*.samsungosp.com` over https. Encryption was cross-checked
against the add-on's Python code.
