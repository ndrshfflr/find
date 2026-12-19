# Plan: push notifications for favourite species

Status: **planned, not started** (written 2026-12-19, narrowed to favourites
the same day). Nothing here is built yet.

**Goal:** an iPhone notification when a new find of one of my favourite
species is reported on arter.dk, also while Skolli is closed. Push is for
favourites only. Red-listed finds near me stay in-app only (the alert card),
so the server never needs to know where I am.

Already in the app, and used by this plan:

- favourite species with arter.dk taxon ids (`js/favourites.js`);
- an in-app alert for new favourite finds (`js/alerts.js`);
- "new since last time" (`js/lastVisit.js`) and the "Siden sidst" filter;
- links that open one find: `https://find.shiffler.dk/?find=<record id>`.

## How web push works on the iPhone

- iOS supports Web Push for web apps **added to the home screen** (iOS 16.4
  and later). It does not work in a normal Safari tab.
- The app asks for permission from a tap (a button). iOS then gives a *push
  subscription*: an endpoint at Apple's push service plus two keys.
- A server sends an encrypted message to that endpoint. Apple delivers it,
  and Skolli's service worker (`sw.js`) shows the notification with the fox
  icon.
- **Every push must show a notification.** There are no silent pushes for
  web apps, so all filtering happens on the server.
- Messages are end-to-end encrypted (RFC 8291) and signed with our own VAPID
  keys (RFC 8292). Apple's push service (a US company, unavoidable for an
  iPhone) sees only that a message was sent, not what it says. No Apple
  developer account is needed.
- Removing Skolli from the home screen ends the subscription. After adding it
  again, the app must register again.

## The server

One small service, for one user:

1. **Poll** `GET https://arter.dk/api/live-records?take=250` every 2–5
   minutes.
2. **Remember the highest record id seen.** arter.dk record ids only grow
   (checked 2026-12-19: a higher id is always a later report), so "new" is
   simply `id > lastId`. On the first poll after a start, only remember it.
3. **Match** each new find against the favourite species: the same rule as
   `Favourites.matches()`, scientific name, subspecies included.
4. **Send** one notification per new favourite find, or one summary when
   several come in the same poll.
5. If the server was down longer than the live feed reaches (about 250 finds,
   roughly 20 hours), catch up with the report-date search:
   `search-record-list?periodFilterField=2&periodFilterMode=1&days=N&taxaIds=…`
   (the same search the app's "Siden sidst" uses for its gap), keeping only
   ids above `lastId`. Or skip the catch-up and send nothing old.

Stored (SQLite or a single JSON file):

- the push subscription (endpoint + keys);
- the favourite species (scientific names + taxon ids), as sent by the app;
- `lastId`, quiet hours, and timestamps for the rate limit.

No location, no name, no email.

API for the app (CORS limited to `https://find.shiffler.dk`):

| Method | Path | Purpose |
| --- | --- | --- |
| `PUT` | `/devices/{deviceId}` | Save the subscription and favourites (sent again whenever favourites change) |
| `DELETE` | `/devices/{deviceId}` | Turn push off and delete everything stored for this device |
| `POST` | `/devices/{deviceId}/test` | Send a test notification |

`deviceId` is a random 128-bit id the app makes once and keeps in
localStorage. Knowing it is what allows changing that device's settings.

**Technology (open source):** Node.js (LTS) with
[`web-push`](https://github.com/web-push-libs/web-push) (MIT) and
`node:sqlite`, as one Docker image. Configured by environment variables:
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `ALLOWED_ORIGIN`,
`POLL_SECONDS`. About 150–250 lines.

**Secrets:** the VAPID private key exists only on the server, never in this
public repository. The server code can live here under `server/`. The
Pages workflow copies only the site files, so it is not published.

## Hosting

| Option | Verdict |
| --- | --- |
| Small VPS at [Hetzner](https://www.hetzner.com/cloud) (Germany) or [Scaleway](https://www.scaleway.com) (France) | **Recommended.** A few euros a month. Docker + Caddy for HTTPS. Reliable timing. |
| GitHub Actions on a schedule | Only for a quick trial: GitHub is US-owned. Scheduled runs are often 10–30+ minutes late and stop after 60 days without commits. Subscription and favourites would have to be copied into repo secrets by hand. |
| ntfy with its iPhone app | Not recommended: it still needs a poller, notifications land in the ntfy app instead of Skolli, and on iPhone instant delivery goes through Google Firebase even when ntfy is self-hosted. |

Not on this laptop: the laptop's Nextcloud/Caddy setup is kept separate from
this app, and the laptop sleeps.

DNS: `push.shiffler.dk` at one.com (the user adds the record).
`cloud.shiffler.dk` on deSEC is not touched.

## Changes in the app

1. **Settings › Favoritarter › "Push-beskeder"**, shown only when running
   from the home screen (`navigator.standalone` or `display-mode:
   standalone`); a normal Safari tab gets a hint to add the app first.
   - "Slå til": `Notification.requestPermission()` →
     `registration.pushManager.subscribe({ userVisibleOnly: true,
     applicationServerKey })` → `PUT /devices/{id}`.
   - "Send test" and "Slå fra" (`DELETE`, then `subscription.unsubscribe()`).
2. **Keep the server in sync:** after favourites change, send them again
   (debounced). On each start, check `pushManager.getSubscription()` and
   re-register if it changed or vanished.
3. **`sw.js`:**
   - `push`: `showNotification(title, { body, icon, tag, data: { url } })`;
   - `notificationclick`: focus Skolli if open, else open `data.url`;
   - `navigator.setAppBadge(n)` with the number of new favourite finds; the
     app clears it on open (`navigator.clearAppBadge()`).
4. **A link for a summary:** `?since=1` turns on the "Siden sidst" filter
   (to build with push; `?find=<id>` already exists).

### Notifications

- One find: title `♥ Solsort`; body `Horsens · for 10 min. siden`; opens
  `/?find=<id>`; `tag` = the record id, so the same find never shows twice
  (the in-app alert card uses the same id).
- Several in one poll: `♥ Solsort og 2 andre favoritfund`; opens
  `/?since=1`, which shows them under "Siden sidst".
- TTL about 1 hour: an old find is not urgent if the phone was offline.
- Optional **quiet hours** (for example 22–07): held back and sent as one
  morning summary.
- Optional **rate limit** (for example 6 per hour), so a common favourite
  such as Solsort cannot flood the phone; above it, one summary.

## Build order

1. Server: poller + matcher + sender + API, tested locally against a desktop
   browser's push service.
2. VAPID keys (`npx web-push generate-vapid-keys`), on the server only.
3. VPS + DNS for `push.shiffler.dk` + HTTPS.
4. App: Settings section, subscribe/unsubscribe, favourites sync, `?since=1`,
   `sw.js` handlers, badge. Test on the iPhone from the home-screen app.
5. Quiet hours, rate limit, README and privacy text.

## Still to decide

- Hosting: Hetzner or Scaleway (or a trial on GitHub Actions first).
- Quiet hours on or off, and which hours.
- Rate limit per hour.
- Catch up after server downtime, or only send what is fresh.

## Risks and limits

- arter.dk's API is undocumented and can change. The poller should log shape
  errors and send nothing rather than junk.
- Keep polling gentle: one request per 2–5 minutes in total.
- Apple may delay pushes in Low Power Mode or Focus modes.
