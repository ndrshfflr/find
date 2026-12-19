# Plan: push notifications for Skolli

Status: **planned, not started** (written 2026-12-19). Nothing here is built yet.

Today the app alerts only while it is open (`js/alerts.js`): new finds of a
favourite species (anywhere in Denmark by default) and new red-listed finds
within a set distance. The goal is the same alerts as iPhone notifications
when the app is closed.

## How web push works on the iPhone

- iOS supports Web Push for web apps **added to the home screen** (iOS 16.4
  and later). It does not work in a normal Safari tab. The app is already
  installed that way.
- The page asks for permission, and it must ask from a tap (a button), not
  on load. iOS then gives a *push subscription*: an endpoint URL at Apple's
  push service plus two keys.
- A server sends a message to that endpoint. Apple delivers it to the phone,
  where the service worker (`sw.js`) shows the notification.
- **Every push must show a visible notification.** iOS has no silent pushes
  for web apps, so the phone can't decide "not near enough, skip it". All
  filtering has to happen on the server.
- The message is end-to-end encrypted (RFC 8291) and signed with our own
  VAPID key pair (RFC 8292). Apple's push service (a US company, and
  unavoidable for an iPhone) sees only that a message went to this
  device, not its content. No Apple developer account is needed.
- Removing the app from the home screen ends the subscription. Adding it
  again gives a new subscription, and the app must re-register.

## Architecture

```
 arter.dk  ──poll every 2–5 min──▶  push server  ──Web Push──▶  Apple push service ──▶ iPhone (sw.js)
                                     ▲    │
             subscribe / settings    │    └─ SQLite: subscriptions, preferences, seen record ids
 find.shiffler.dk (the app)  ────────┘
```

GitHub Pages is static, so a small server is needed. It has three parts:

1. **Poller:** fetches `GET https://arter.dk/api/live-records?take=250`
   every 2–5 minutes (one poll serves all devices), and keeps the record
   ids already seen so only new finds count. The first poll after a start
   only records ids, like `alerts.js` does.
2. **Matcher:** for each new find and each subscription, it checks:
   - favourite species: the scientific name matches (same rule as
     `js/favourites.js`, including subspecies), within the chosen distance
     or anywhere;
   - red-listed: RE–NT, within the chosen distance.
3. **Sender:** builds the notification and sends it with a Web Push library.
   A 404 or 410 from the push service means the subscription is gone: delete
   it.

Plus a small HTTP API for the app (CORS limited to `https://find.shiffler.dk`):

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/vapid-public-key` | Public key for `pushManager.subscribe` (it can also just be in the app's code; it is public) |
| `PUT` | `/devices/{deviceId}` | Save or replace the subscription and preferences |
| `DELETE` | `/devices/{deviceId}` | Turn push off and delete everything stored for this device |
| `POST` | `/devices/{deviceId}/test` | Send a test notification |

`deviceId` is a random 128-bit id the app makes once and keeps in
localStorage. It is the only "account". Knowing it is what allows changing a
device's settings. No sign-in, no email.

### Stored per device (and nothing else)

- the push subscription (endpoint + keys);
- favourite species: scientific names (and taxon ids, for later use);
- favourite alert distance (`all`, km, or off) and red-listed alert distance
  (km or off);
- the **alert position** (see decision 2), rounded to about 1 km;
- quiet hours, and timestamps for rate limiting.

### Technology (open source)

- Node.js (LTS) with the [`web-push`](https://github.com/web-push-libs/web-push)
  library (MIT), and SQLite through Node's built-in `node:sqlite`. It is one
  small service with no framework. Plain JavaScript, like the app.
- Or Python with [`pywebpush`](https://github.com/web-push-libs/pywebpush)
  (MPL-2.0) and `sqlite3`, if that is easier to run where it is hosted.
- One Docker image, configured with environment variables:
  `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
  (`mailto:` address or site URL), `ALLOWED_ORIGIN`, `POLL_SECONDS`.

**Secrets:** the VAPID private key exists only on the server. It must never
be in the repository: the repo is public. The server code itself can live in
this repo under `server/`, because it holds no secrets. The Pages workflow
only copies the listed site files, so `server/` is not published.

## Hosting (decision 1)

It must run around the clock. The laptop's Nextcloud/Caddy setup is
explicitly not to be used for this app, and a laptop sleeps anyway.

| Option | Where | Notes |
| --- | --- | --- |
| **Small VPS** (recommended) | [Hetzner Cloud](https://www.hetzner.com/cloud) (Germany) or [Scaleway](https://www.scaleway.com) (France) | A few euros a month. Full control: Docker + a reverse proxy with automatic HTTPS (Caddy). Room for other small services later. |
| Serverless functions + cron | [Scaleway Serverless](https://www.scaleway.com/en/serverless-functions/) (France) | No server to maintain; a cron trigger runs the poller. Needs a managed database or object storage for state; more moving parts. |
| Small managed host | [Uberspace](https://uberspace.de) (Germany) | Cheap, pay-what-you-want shared hosting with long-running processes. Less control. |

DNS: a subdomain such as `push.shiffler.dk`, as an A/AAAA or CNAME record at
one.com (the user adds it). `cloud.shiffler.dk` on deSEC is not touched.

## Changes in the app

1. **Open a find from a link:** `https://find.shiffler.dk/?find={recordId}`
   opens that find's details sheet, even if it is no longer in the live feed:
   load it from `/api/Records/{id}` and map it to a find. A notification tap
   needs this. It is useful for sharing too.
2. **Settings › "Push-beskeder"** (shown only when installed on the home
   screen, i.e. `navigator.standalone` / `display-mode: standalone`):
   - "Slå push-beskeder til" button → `Notification.requestPermission()` →
     `registration.pushManager.subscribe({ userVisibleOnly: true,
     applicationServerKey })` → `PUT /devices/{id}`;
   - a "Send test" button and "Slå fra" (calls `DELETE`, then
     `subscription.unsubscribe()`);
   - a hint for a normal Safari tab: add the app to the home screen first.
3. **Keep the server in sync:** after favourites or alert settings change,
   send the new preferences (debounced). On each app start, check that the
   subscription still exists (`pushManager.getSubscription()`) and send it
   again if it changed.
4. **`sw.js`:**
   - `push` event: `showNotification(title, { body, icon, tag, data: { url } })`;
   - `notificationclick` event: focus the open app or open `data.url`;
   - optional: `navigator.setAppBadge(n)` for the number of unseen finds.
5. **Avoid double alerts:** if the app is open and visible, the in-app card
   already shows the find. The service worker can skip the notification when
   a visible client exists. But iOS requires a shown notification for each
   push, so on iOS show it anyway with the same `tag`.
6. README: describe push, the server, what is stored and how to delete it.

### Notification content

- Title: `♥ Solsort` (favourite) or `CR · Vandstær` (red-listed).
- Body: `4,2 km mod NØ · Horsens · for 10 min. siden`. The distance is
  measured from the alert position.
- `tag`: the record id, so the same find never shows twice.
- Several new finds in one poll for one device: one notification,
  `Solsort og 2 andre nye fund`, opening the list.

## Decisions to make before building

1. **Hosting:** VPS (Hetzner or Scaleway), serverless, or Uberspace (see
   above).
2. **Location for "near me" alerts:** the server can't see the phone's live
   position, and a closed web app can't send it in the background. Options:
   a. a fixed **home area** set on a map in Settings (predictable, most
      private);
   b. the **last position** the app saw, sent when the app is open (it gets
      stale when travelling);
   c. both: home area, updated with the last position if it is newer than
      N hours;
   d. no distance alerts by push, only favourites anywhere (no location
      stored at all).
3. **Which alerts by push:** favourites only, red-listed near me only, or
   both (each with its own on/off).
4. **Quiet hours:** for example 22–07, with finds held back and sent as one
   summary in the morning, or dropped.
5. **Rate limit:** a maximum number of notifications per hour, after which
   finds are batched.
6. **Validated finds only?** arter.dk finds can be unvalidated. Possibly
   notify only for some validation statuses, or say so in the text.

## Build order (when we start)

1. Make decisions 1–6.
2. App: open a find from `?find={id}` (useful on its own; ship first).
3. Server MVP: poller + matcher + sender + API, SQLite, Docker. Test locally
   against a desktop browser's push service first.
4. Make VAPID keys (`npx web-push generate-vapid-keys`) and put them on the
   server only.
5. Hosting + DNS for `push.shiffler.dk` + HTTPS.
6. App: Settings section, subscribe/unsubscribe, preference sync, `sw.js`
   handlers. Test on the iPhone from the home-screen app.
7. Polish: summaries, quiet hours, badge, README and privacy text.

## Risks and limits

- **arter.dk's API is undocumented** and can change. The poller should log
  shape errors and stop sending (no junk notifications). Keep the polling
  gentle: one request per 2–5 minutes in total.
- **iOS delivery is best effort:** Apple may delay pushes while the phone
  is in Low Power Mode or Focus mode.
- If the phone is offline for a long time, Apple may drop old messages. Set
  a TTL of about 1 hour: old finds are not urgent.
- **Declarative Web Push** (Safari 18.4+) can show a notification even if
  the service worker fails. It is optional; the classic service-worker push
  is enough and works on all supported iOS versions.
