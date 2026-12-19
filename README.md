# Skolli – recent species finds from arter.dk

A small personal web app (PWA) that shows the most recent species finds
("fund") reported on [arter.dk](https://arter.dk) on a map of Denmark, sorted
and filtered by Danish Red List status, with routes to each find.

The name is an old Norse nickname for the fox, "the skulker"; the icon is a
fox with its nose to the ground.

It runs at **https://find.shiffler.dk** and is meant to be added to an iPhone
home screen. The app's interface is in Danish.

**Data source:** all species data comes from [arter.dk](https://arter.dk), run
by Miljøstyrelsen (the Danish Environmental Protection Agency). This app is
not affiliated with arter.dk. Photos belong to their photographers and are
shown with their name and licence.

## Features

- Map (Leaflet + markercluster, OpenStreetMap tiles) with the latest up to 250
  finds, coloured by red-list status. Red-listed finds (RE, CR, EN, VU, NT) are
  larger and drawn on top; clusters take the colour of their most threatened
  find. Foldable legend.
- Optional aerial photo layer from Klimadatastyrelsen (Datafordeleren), if you
  enter your own free API key in the app's settings.
- Details sheet: photos with photographer and licence, names, red-list badge,
  protection status, observation and report time (Danish time), place,
  coordinates, distance and direction from you, and the extra fields arter.dk
  has for the find. Blurred or uncertain locations are drawn as circles.
- Route: draw a walking, cycling or driving route in the app
  (openrouteservice), or hand off to CoMaps or OsmAnd for turn-by-turn
  navigation.
- List view sorted by red-list status (RE → CR → EN → VU → NT → DD → LC → NA →
  NE → unknown, newest first within each), newest or nearest. Filters for
  red-list status (one-tap "Kun rødlistede"), species group, time window and
  distance. Sort, filters, map layer and map position are remembered.
- **7 days:** the "7 dage" chip switches from the live feed (about the last
  22 hours) to red-listed finds from the last 7 days, using arter.dk's search.
  The red-list chips choose what is searched for (default RE–NT). All finds
  of your favourite species from the last 7 days are included too, whatever
  their red-list status.
- **New red-listed finds near you:** while the app is open, a new red-listed
  find within a chosen distance (default 10 km, set in Settings) shows an
  alert card, and its marker pulses. A new find of a favourite species does
  the same, anywhere in Denmark by default (Settings › Favoritarter ›
  "Besked om nye fund": all of Denmark, a distance, or off).
- **Saved finds:** "Gem" in the details sheet keeps a find (with its details)
  on the phone; the "Gemte" tab lists them, also offline.
- **Favourite species:** tap "♥ Favoritart" in a find, or search arter.dk's
  species list under Settings › Favoritarter (or "Vælg favoritarter" in the
  filters). Finds of favourite species get a heart on their map marker (and
  on any cluster that holds one), a heart and a coloured edge in the list,
  and are drawn on top of other markers. The filters have a "Kun
  favoritarter" chip. Finds are matched on the scientific name, and a
  favourite species also matches its subspecies. The list is stored only on
  the phone.
- **New since last time:** when you open the app, a card says how many finds
  were reported since your previous visit ("23 nye siden i går kl. 18.40 ·
  ♥ 3"). "Vis" shows only those (also under Tidsrum › "Siden sidst" in the
  filters); they get an outlined "Ny" in the list and a dot on the map. A
  visit counts once the app has been open for 20 seconds, so a quick
  accidental open does not use them up. arter.dk record ids only grow, so
  the app just remembers the highest id seen. If you were away longer than
  the live feed reaches (about 20 hours), the red-listed and favourite finds
  from the gap are fetched from the search by report date (up to 30 days
  back); common species from the gap are left out.
- **Links to a find:** `https://find.shiffler.dk/?find=<record id>` opens
  that find, also when it is no longer in the live feed (its red-list status
  is then taken from the species).
- Works offline with the last fetched finds ("Offline – data fra kl. …").
  Refreshes every 2 minutes while the app is open, plus a refresh button and
  pull-to-refresh in the list. No polling in the background.

## Run it locally

No build step and no dependencies to install. Serve the folder with any
static web server, for example:

```bash
python3 -m http.server 8173 --bind 127.0.0.1
```

Then open http://localhost:8173. Location works on `localhost` because
browsers treat it as a secure origin. For testing without GPS, add
`?mockpos=56.15,10.2` (a fake position) or `?mockpos=denied` (a refused
permission) to the URL; this only works on localhost.

## Project layout

| Path | What it is |
| --- | --- |
| `index.html`, `css/app.css` | App shell and styles (light and dark theme) |
| `js/arterApi.js` | **Every arter.dk call, the field mapping and the enum tables.** If arter.dk changes its API, fix it here. |
| `js/app.js` | Wiring: state, polling, views, filters panel, settings |
| `js/map.js` | Leaflet map, markers, clusters, position, route line |
| `js/details.js`, `js/sheet.js` | Details bottom sheet and photo viewer |
| `js/list.js`, `js/filters.js` | List view, sorting and filters |
| `js/alerts.js` | Alert for new red-listed finds near you |
| `js/saved.js` | Saved finds (localStorage) |
| `js/favourites.js` | Favourite species (localStorage) and matching finds to them |
| `js/lastVisit.js` | "New since last time": the previous visit's highest record id |
| `js/route.js` | openrouteservice and navigation-app links |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: service worker, manifest, icons |
| `docs/push-notifications-plan.md` | Plan for push notifications for favourite species (not built yet); not published on the site |
| `vendor/` | Leaflet 1.9.4 and Leaflet.markercluster 1.5.3 (BSD-2 / MIT), vendored so the app needs no CDN |

## arter.dk endpoints

arter.dk has no documented public API. The app uses the JSON endpoints that
arter.dk's own website uses (checked 2026-12-18). Both allow calls from any
origin (`Access-Control-Allow-Origin: *`), so no backend is needed.

- `GET https://arter.dk/api/live-records?take=250`: newest finds (max 250).
- `GET https://arter.dk/api/Records/{recordId}`: details for one find, fetched
  only when a find is opened (or linked with `?find=`), then cached in
  memory. Its `redlistStatus` is null.
- `GET https://arter.dk/api/Records/search-record-list?…`: the website's
  search, used for "7 dage" (it is a GET with query parameters, not a POST).
  The app sends `periodFilterMode=1&days=7&periodFilterField=1` (last 7 days
  by observation date; `periodFilterField=2` counts by report date, used for
  "new since last time"), `orderBy=1` (newest first), `take=500` and one
  `redListStatus=` per category. A second search sends one `taxaIds=` per
  favourite species instead (with `includeDescendantTaxons=true`, so
  subspecies count). Several values of one parameter are OR'ed; different
  parameters are AND'ed, hence two searches. (`taxonNames=` is ignored by
  the server.) The taxon id comes from the species search or the details
  endpoint's `taxonId`; favourites saved without one are looked up by name. Items have the same shape as the details
  endpoint and include `redlistStatus`. The search index lags the live feed
  by about a day, so the app merges both. It is fetched at most every 15
  minutes, or when you change the red-list chips or pull to refresh.
- `GET https://arter.dk/api/taxa/search?searchText=…&take=25`: the
  website's species search (Danish or scientific name), used to add
  favourite species. Only results of rank species or lower (`rank` ≥ 2000)
  are offered. Items carry `scientificName`, `acceptedVernacularName`,
  `speciesGroup` and `administrativeLists.redlist`.
- Photos: arter.dk stores scaled copies next to each photo
  (`…_small.jpg`, 192×256, and `…_medium.jpg`, 576×768). The list uses
  `_small` and the details sheet uses `_medium`, which keeps mobile data use
  low (originals are often 2+ MB). Full-screen view loads the original.

The red-list status is taken from the live feed (or the search), because the
details endpoint returns `null` for it. Media `type` is 1 = image, 2 = video,
3 = audio (older photos have 0); only images are shown. The enum labels (validation status, life
stage, habitat, substrate, behaviour, sex, licence) were copied from the
arter.dk front-end code.

## Routes in the app: openrouteservice key

The in-app route uses [openrouteservice](https://openrouteservice.org) by
HeiGIT (Heidelberg, Germany), which is open source and has a free API key.
The key is **never** in the code or this repository, because the site and the
repository are public.

1. Create a free account at https://account.heigit.org/ and copy your API
   key.
2. In the app, tap the settings icon (top right), paste the key under
   "Rute i appen (openrouteservice)" and tap **Gem**.

The key is stored only on your phone (`localStorage`) and sent only to the
routing server. Until a key is set, the in-app route is hidden and the Route
button offers CoMaps and OsmAnd only.

Note: HeiGIT moved the API from `api.openrouteservice.org` (shut down
2026-11-24) to `https://api.heigit.org/openrouteservice`. The app uses the new
address. Under "Egen ruteserver" in settings you can point the app at your
own server instead, for example a self-hosted
[openrouteservice](https://github.com/GIScience/openrouteservice) (Docker) on
your own machine. A self-hosted [GraphHopper](https://github.com/graphhopper/graphhopper)
(Germany) would also work but needs a small change in `js/route.js`, because
its API differs.

## Navigation apps

The Route button can also open two open-source navigation apps. The URL
formats were taken from each app's own source code:

- **[CoMaps](https://www.comaps.app)** (`geo-navigation:///directions?destination=LAT,LON`).
  Only the destination is sent, so the route starts from the phone's live
  location. The app uses its last-used travel mode, because this link format
  has none. iOS hands `geo-navigation` links to whichever navigation app
  claims them (for example the default navigation app), not always CoMaps.
  (On iOS, CoMaps' own `cm://route` links leave the start and destination
  unmarked, and it ignores the route in Organic Maps' `om://` links.)
- **OsmAnd** (`osmandmaps://navigate?lat=…&lon=…&title=…`). It starts
  navigation from your position using the profile selected in OsmAnd.

If an app is not installed, the app shows a link to it on the App Store (and
for OsmAnd, a link to the route on osmand.net).

## Aerial photos (optional)

Klimadatastyrelsen's orthophotos are available in Web Mercator from
Datafordeleren (`orto_foraar_webm`, tile matrix set
`DFD_GoogleMapsCompatible`). They need a free API key from
https://datafordeler.dk/. Paste it in settings under "Luftfoto"; a layer
switcher then appears on the map. Like the routing key, it is stored only on
the phone. (Dataforsyningen's older token-based services are being closed and
moved to Datafordeleren.)

## Deployment (GitHub Pages)

The site is static and deployed by `.github/workflows/pages.yml` on every
push to `main`, using the official `actions/upload-pages-artifact` and
`actions/deploy-pages`. There is no build step: the workflow copies the site
files into `_site` and stamps the service worker's cache name with the commit
hash, so installed copies pick up a new version on their next launch.

One-time setup:

1. Repository **Settings › Pages › Build and deployment › Source:**
   "GitHub Actions".
2. The `CNAME` file sets the custom domain `find.shiffler.dk`. Check that it
   shows under **Settings › Pages › Custom domain**, and once the DNS check
   passes, tick **Enforce HTTPS**. HTTPS is required: iOS only gives a web
   page your location over HTTPS.
3. DNS at one.com (zone `shiffler.dk`): a `CNAME` record from `find` to
   `<github-username>.github.io`.
4. Verify `shiffler.dk` for your GitHub account (**Settings › Pages › Add a
   domain**), which adds a `TXT` record at one.com. This stops anyone else
   from claiming `find.shiffler.dk` on GitHub Pages.

Because the repository is public, never commit keys, tokens or other secrets.

## Add it to the iPhone home screen

1. Open https://find.shiffler.dk in **Safari**.
2. Tap the Share button, then **Add to Home Screen**, then **Add**.
3. Start it from the home-screen icon. It opens full screen like an app.
4. Allow location access when asked, to see distances and in-app routes.
   You can change this later in iOS Settings › Privacy & Security › Location
   Services › Safari Websites.

## Licence and credits

- Data: [arter.dk](https://arter.dk) / Miljøstyrelsen. Photos © their
  photographers, under the licence shown with each photo.
- Map: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.
- [Leaflet](https://leafletjs.com) (BSD-2-Clause) and
  [Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster) (MIT).
- Routing: [openrouteservice](https://openrouteservice.org) by HeiGIT.
