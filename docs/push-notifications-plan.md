# Plan: push notifications for favourite species

Status: **planned; the iPhone side is tested** (written 2026-12-19, narrowed
to favourites and decided the same day). The server is not built yet.

**Tested 2026-12-19 on the user's iPhone:** `sw.js` shows pushed
notifications and opens their link on tap, and Settings has a "Push-beskeder
(test)" section (`js/pushTest.js`) that subscribes with a **test** VAPID key
and shows the subscription. A notification sent by hand from pan with
`web-push` 4.0.0 (`~/.local/share/skolli-push-test/send.js`, private test key
in `vapid.json` there, never in the repo) was accepted by Apple (HTTP 201),
arrived, and opened `/?find=<id>` on tap. When the real server is built, it
gets its own key pair, the test section becomes the real "Push-beskeder"
section, and the phone subscribes again.

## Decisions (2026-12-19)

| Question | Decision |
| --- | --- |
| Hosting | **The existing door** (Hetzner CPX02, Helsinki) runs the service and sends; **pan's Caddy** forwards `find.shiffler.dk/push/` to it over NetBird. No new server, domain or certificate |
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

API for the app, reached as `https://find.shiffler.dk/push/…` (same origin as
the app, so no CORS; see Hosting):

| Method | Path | Purpose |
| --- | --- | --- |
| `PUT` | `/push/devices/{deviceId}` | Save the subscription and favourites (sent again whenever favourites change) |
| `DELETE` | `/push/devices/{deviceId}` | Turn push off and delete everything stored for this device |
| `POST` | `/push/devices/{deviceId}/test` | Send a test notification |

`deviceId` is a random 128-bit id the app makes once and keeps in
localStorage. Knowing it is what allows changing that device's settings.

**Technology (open source):** Node.js (LTS) with
[`web-push`](https://github.com/web-push-libs/web-push) (MIT) and
`node:sqlite`, run as a plain systemd service (no Docker: the door has 1 GB
of RAM). Configured by an environment file: `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `LISTEN` (the door's NetBird address
and a port), `POLL_SECONDS`. About 150–250 lines.

**Secrets:** the VAPID private key exists only on the door (root-only
environment file), never in this repository. The server code lives here
under `server/`; the site deploy copies only the site files, so it is not
published.

## Hosting

**Chosen (2026-12-19): the door sends, pan fronts the API.**

```
arter.dk ◀── poll ── door (CPX02, always on) ── Web Push ──▶ Apple ──▶ iPhone
                       ▲ API on the NetBird address only
                       │ NetBird
iPhone ── https://find.shiffler.dk/push/… ──▶ door HAProxy (SNI passthrough) ──▶ pan: Caddy ─┘
```

- **The door** (Hetzner CPX02 "door", Helsinki, Ubuntu; already paid for)
  runs the service around the clock. Checked 2026-12-19: about 690 of 927 MB
  RAM free, 16 GB disk free, load about 0.2. It already runs HAProxy,
  NetBird, vardr-knock and chrony; no Docker or Node yet. The service only
  makes outgoing connections (arter.dk, Apple), and its API listens **only
  on the door's NetBird address**, never on a public port.
- **pan** is not used for sending, because it sleeps in its normal power
  mode. Its Caddy (which serves Skolli once find.shiffler.dk has moved from
  GitHub Pages to pan) gets one extra route: `find.shiffler.dk/push/*` →
  `reverse_proxy` to the door's NetBird address. TLS stays where it is: no
  new domain, no new certificate, no HAProxy change.
- **Trade-off:** registering or changing favourites only reaches the door
  while pan is awake. The app retries later; notifications keep coming from
  the door with the last list it received.
- **Prerequisite:** the move of find.shiffler.dk to pan must be finished
  (SelfHosting notes: `skolli-hosting`).
- The door is shared with the Vardr and connection-log work: install through
  a script (`server/install.sh`) with a sandboxed systemd unit
  (`DynamicUser`, `ProtectSystem=strict`, `StateDirectory`).

Considered and not chosen: a new Hetzner VPS (a few euros a month, not
needed); everything on the door with its own `push.shiffler.dk` name and
certificate (more on the door, which is kept thin); everything on pan (pan
sleeps); a GitHub Actions schedule (US-owned, often late); ntfy
(notifications land in the ntfy app, and on iPhone instant delivery goes
through Google Firebase).

## Changes in the app

1. **Settings › Favoritarter › "Push-beskeder"**, shown only when running
   from the home screen (`navigator.standalone` or `display-mode:
   standalone`); a normal Safari tab gets a hint to add the app first.
   - "Slå til": `Notification.requestPermission()` →
     `registration.pushManager.subscribe({ userVisibleOnly: true,
     applicationServerKey })` → `PUT /push/devices/{id}`.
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

0. Prerequisite: find.shiffler.dk served from pan (separate task).
1. Server: poller + matcher + grouping + hourly limit + sender + API, in
   `server/`, tested locally against a desktop browser's push service.
2. On the door (with the user's OK): Node.js LTS, the service as a
   sandboxed systemd unit bound to the NetBird address, state in
   `/var/lib/skolli-push`. VAPID keys (`npx web-push generate-vapid-keys`)
   are made there and stay there.
3. On pan: the `find.shiffler.dk/push/*` route in Caddy to the door.
4. App: Settings section, subscribe/unsubscribe, favourites sync, `?since=1`,
   `sw.js` handlers, badge. Test on the iPhone from the home-screen app.
5. README and privacy text: what is stored, and how to turn it off and delete it.

## Risks and limits

- arter.dk's API is undocumented and can change. The poller should log shape
  errors and send nothing rather than junk.
- Keep polling gentle: one request per 2–5 minutes in total.
- Apple may delay pushes in Low Power Mode or Focus modes.
