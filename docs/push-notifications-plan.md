# Plan: push notifications for favourite species

Status: **planned, not started** (written 2026-12-19, narrowed to favourites
and decided the same day). Nothing here is built yet.

## Decisions (2026-12-19)

| Question | Decision |
| --- | --- |
| Hosting | A small **Hetzner Cloud** VPS (Germany), Docker + Caddy, at `push.shiffler.dk` |
| Night-time | **No quiet hours on the server.** iOS Focus/Sleep silences notifications at night; they wait on the lock screen |
| Bursts | **Group** the finds from one poll into one notification, and **at most 6 notifications per hour**; after that, one summary when the hour is over |
| After downtime | **No catch-up.** Only fresh finds are sent; missed ones show in the app under "Siden sidst" |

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
5. **No catch-up** after downtime: on start, the first poll only sets
   `lastId`, so nothing old is sent. The app's "Siden sidst" shows what was
   missed.

Stored (SQLite or a single JSON file):

- the push subscription (endpoint + keys);
- the favourite species (scientific names + taxon ids), as sent by the app;
- `lastId`, and the send times of the last hour (for the limit of 6 per hour).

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

**Chosen: a small [Hetzner Cloud](https://www.hetzner.com/cloud) VPS
(Germany)**, the smallest shared-CPU type in a German or Finnish location,
Debian or Ubuntu, a few euros a month. On it: Docker, and Caddy for HTTPS
(Let's Encrypt). A firewall that allows only 22 (SSH, key login only), 80
and 443.

The user creates the Hetzner account and the server (payment and sign-up
are theirs), and adds an SSH key. Claude then sets the server up over SSH.

Considered and not chosen: Scaleway (France; similar), a home device such as
a Raspberry Pi (needs an always-on device and a public HTTPS address), a
GitHub Actions schedule (US-owned, runs often late, stops after 60 days
without commits), and ntfy (notifications land in the ntfy app, and on
iPhone instant delivery goes through Google Firebase).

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
- At most **6 notifications per hour**. Finds after that are collected and
  sent as one summary (`♥ 9 nye favoritfund`, opens `/?since=1`) when the
  hour is over, so a common favourite such as Solsort cannot flood the phone.
- TTL about 1 hour: an old find is not urgent if the phone was offline.
- No quiet hours: iOS Focus/Sleep handles the night.

## Build order

1. Server: poller + matcher + grouping + hourly limit + sender + API, in
   `server/`, tested locally against a desktop browser's push service.
2. **User:** create the Hetzner Cloud server with an SSH key, and add the DNS
   record for `push.shiffler.dk` at one.com.
3. Set up the server over SSH: updates, firewall, Docker, Caddy, the service.
   VAPID keys (`npx web-push generate-vapid-keys`) are made there and stay
   there.
4. App: Settings section, subscribe/unsubscribe, favourites sync, `?since=1`,
   `sw.js` handlers, badge. Test on the iPhone from the home-screen app.
5. README and privacy text: what is stored, and how to turn it off and delete it.

## Risks and limits

- arter.dk's API is undocumented and can change. The poller should log shape
  errors and send nothing rather than junk.
- Keep polling gentle: one request per 2–5 minutes in total.
- Apple may delay pushes in Low Power Mode or Focus modes.
