// All calls to arter.dk live in this module, together with the field mapping
// and the enum tables. arter.dk has no documented public API: these are the
// JSON endpoints its own website uses (checked 2026-12-18). If they change,
// this is the only file that should need fixing.

const API_BASE = 'https://arter.dk/api';
const SITE_BASE = 'https://arter.dk';
export const LIVE_MAX_TAKE = 250; // the server caps take at 250

export class ArterApiError extends Error {
  constructor(message, { cause, kind = 'network' } = {}) {
    super(message, { cause });
    this.name = 'ArterApiError';
    this.kind = kind; // 'network' | 'http' | 'shape'
  }
}

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

// Danish Red List (IUCN categories). Listed in threat order, which is the
// sort order; the numeric `value` is what arter.dk sends and is NOT ordered.
// Colours are the common IUCN category colours; `ink` is a readable text
// colour on top of `color`.
export const REDLIST = [
  { value: 8, code: 'RE', da: 'Regionalt uddød', en: 'Regionally extinct', color: '#9b4f96', ink: '#ffffff', redListed: true },
  { value: 1, code: 'CR', da: 'Kritisk truet', en: 'Critically endangered', color: '#d81e05', ink: '#ffffff', redListed: true },
  { value: 3, code: 'EN', da: 'Truet', en: 'Endangered', color: '#fc7f3f', ink: '#1a1a1a', redListed: true },
  { value: 9, code: 'VU', da: 'Sårbar', en: 'Vulnerable', color: '#f9e814', ink: '#1a1a1a', redListed: true },
  { value: 7, code: 'NT', da: 'Nær truet', en: 'Near threatened', color: '#cce226', ink: '#1a1a1a', redListed: true },
  { value: 2, code: 'DD', da: 'Utilstrækkelig data', en: 'Data deficient', color: '#9e9e94', ink: '#1a1a1a', redListed: false },
  { value: 4, code: 'LC', da: 'Livskraftig', en: 'Least concern', color: '#60c659', ink: '#1a1a1a', redListed: false },
  { value: 5, code: 'NA', da: 'Ikke relevant', en: 'Not applicable', color: '#d1d1c6', ink: '#1a1a1a', redListed: false },
  { value: 6, code: 'NE', da: 'Ikke vurderet', en: 'Not evaluated', color: '#d1d1c6', ink: '#1a1a1a', redListed: false },
  { value: null, code: '–', da: 'Ukendt', en: 'Unknown', color: '#d1d1c6', ink: '#1a1a1a', redListed: false },
].map((r, rank) => ({ ...r, rank, key: r.value === null ? 'unknown' : r.code }));

const REDLIST_BY_VALUE = new Map(REDLIST.map((r) => [r.value, r]));
export const REDLIST_UNKNOWN = REDLIST[REDLIST.length - 1];
export const redlistByValue = (v) => REDLIST_BY_VALUE.get(v ?? null) ?? REDLIST_UNKNOWN;
export const redlistByKey = (k) => REDLIST.find((r) => r.key === k) ?? REDLIST_UNKNOWN;

export const SPECIES_GROUPS = {
  0: 'Ingen',
  1: 'Planter',
  2: 'Svampe',
  3: 'Pattedyr',
  4: 'Fugle',
  5: 'Fisk',
  6: 'Krybdyr og padder',
  7: 'Edderkopper og mider',
  8: 'Insekter',
  9: 'Tusindben m.fl.',
  10: 'Andre dyr',
  11: 'Tang og alger',
  12: 'Mosser',
};

// The following tables are copied from the arter.dk front-end code.
const VALIDATION_STATUS = {
  1: 'Fællesskabsvalideret',
  2: 'Sandsynlighedsvalideret',
  3: 'Ikke valideret',
  4: 'Mangler artsforslag',
  5: 'Ekspertvalideret',
  6: 'Fra ekstern kilde',
  7: 'På pause',
  8: 'Personliggjort fund',
  9: 'Kladde',
};

const SEX = { 1: 'Han', 2: 'Hun', 3: 'Arbejder' };

const LIFE_STAGE = {
  1: 'Æg', 2: 'Larve', 3: 'Puppe', 4: 'Nymfe', 5: 'Nyforvandlet', 6: 'Unge', 7: 'Juvenil', 8: 'Voksen',
  9: 'Tetrasporofyt', 10: 'Gametofyt', 11: 'Mikrothallus', 12: 'Makrothallus', 13: 'Sporofyt/med sporehuse',
  14: 'Frø', 15: 'Kimplante', 16: 'Vegetativ', 17: 'Blomstrende', 18: 'Frugtbærende', 19: 'Med frugtlegemer',
  20: 'Ukønnet stadie (med konidier, isidier eller soredier)', 21: 'Vegetativt mycelie/thallus', 22: 'Sklerotie',
  23: 'Mykorrhiza', 24: 'Symptom', 25: 'Pyknide-stadie', 26: 'Æcidium-stadie', 27: 'Urenidium-stadie',
  28: 'Teliospore-stadie', 30: 'Æghob', 31: 'Larvekoloni', 32: 'Gametofyt med rhizoidknolde/ynglelegemer/yngleskud',
};

const BEHAVIOR = {
  1: 'Jagende', 2: 'Spisende', 3: 'Hvilende/rastende', 4: 'Trækkende', 5: 'Flyvende', 6: 'I parring',
  7: 'Under forvandling', 8: 'I dvale', 9: 'Æglæggende', 10: 'Legende', 11: 'Anden', 12: 'Ynglende',
};

const CONDITION = { 1: 'Levende', 2: 'Død', 3: 'Dræbt', 4: 'Bekæmpet' };

const HABITAT = {
  101: 'Skov', 1: 'Skov: Løvskov', 2: 'Skov: Løvskov med naturskovspræg', 3: 'Skov: Nåleskov/plantage',
  4: 'Skov: Nåleskov med naturskovspræg', 5: 'Skov: Blandskov', 6: 'Skov: Blandskov med naturskovspræg',
  7: 'Skov: Sumpskov', 16: 'Skov: Græsningsskov/dyrehave', 50: 'Skov: Skovlysning', 51: 'Skov: Skovvej',
  102: 'Græsland og hede', 15: 'Græsland/overdrev', 11: 'Hede/klithede', 52: 'Overdrevskrat',
  53: 'Vejkant/vejskrænt', 103: 'Mose og eng', 14: 'Mose', 8: 'Pilemose/-krat', 54: 'Højmose', 12: 'Eng',
  55: 'Rigkær', 56: 'Overgangskær', 57: 'Fattigkær', 58: 'Rørsump', 59: 'Kildevæld', 104: 'Kyst',
  40: 'Kyst: Strand', 43: 'Kyst: Vade', 13: 'Kyst: Strandeng/strandoverdrev', 60: 'Kyst: Strandrørsump',
  41: 'Kyst: Strandsø/kystlagune', 10: 'Kyst: Klit', 61: 'Kyst: Kystskrænt/klint', 62: 'Kyst: Kystkrat',
  48: 'Kyst: Havn', 105: 'Agerland', 19: 'Dyrket græsmark', 20: 'Dyrket mark', 21: 'Brakmark',
  22: 'Levende hegn', 63: 'Agerland: Vejkant/vejskrænt', 106: 'By', 30: 'Bymiljø',
  27: 'Indendørs, opvarmet bygning', 28: 'Indendørs, uopvarmet bygning', 26: 'Bygning udvendigt', 18: 'Have',
  17: 'Park/kirkegård', 23: 'Industrielt habitat (råstofgrav, savværk m.v.)', 31: 'Ruderat',
  37: 'Sø og vandhul (fersk)', 65: 'Sø, klart vand', 66: 'Sø, uklart vand', 67: 'Sø, brunt vand',
  68: 'Vandhul, klart vand', 69: 'Vandhul, uklart vand', 70: 'Vandhul, brunt vand', 38: 'Temporært vandhul',
  108: 'Vandløb', 32: 'Kilde', 33: 'Bæk', 34: 'Mellemstort vandløb', 35: 'Stort vandløb', 36: 'Kanal/grøft',
  71: 'Temporært vandløb', 109: 'Hav', 44: 'Åbent hav', 47: 'Beskyttet hav', 45: 'Rev', 46: 'Havgræsbed',
  49: 'Andet', 74: 'Klippe', 24: 'Sten', 25: 'Murværk', 29: 'Vej, befæstet areal',
};

const SUBSTRATE = {
  26: 'Dyr', 24: 'Hvirveldyr (levende)', 25: 'Hvirveldyr (ådsel, fjer, pels m.v.)', 42: 'Andre dyr (levende)',
  48: 'Andre dyr (døde)', 23: 'Ekskrementer', 15: 'Planter', 41: 'Bark af levende træer',
  13: 'Ved og rødder af levende træer', 17: 'Levende blade', 18: 'Levende blomster',
  43: 'Levende urtestængler, græsstrå m.v.', 16: 'Rakler og frugter af vedplanter', 19: 'Bladmos', 20: 'Levermos',
  21: 'Tørvemos', 44: 'Bark af døde træer', 12: 'Ved og rødder af døde træer',
  11: 'Træflis, barkflis og savsmuld', 14: 'Løv- eller nåledække, løse blade og nåle',
  49: 'Døde urtestængler, græsstrå m.v.', 45: 'Svampe og alger', 27: 'Svampe', 46: 'Laver', 28: 'Svampedyr',
  22: 'Tang og alger', 50: 'Opskyllet tang', 1: 'Jord og sten', 8: 'Muld', 7: 'Mor', 3: 'Ler', 5: 'Kalk',
  6: 'Tørv', 47: 'Humus', 39: 'Dynd', 10: 'Gødet jord', 4: 'Sand', 2: 'Småsten/grus', 29: 'Store sten',
  30: 'Sur sten', 31: 'Kalksten', 32: 'Beton', 33: 'Bygningssten (tegl, mursten m.v.)', 34: 'Asfalt',
  35: 'Brandplet', 40: 'Andet substrat',
};

const LICENSES = {
  NoCopyright: 'CC0',
  SourceIndication: 'CC BY',
  SourceIndicationNonCommercial: 'CC BY-NC',
  SourceIndicationNonCommercialNoDerivatives: 'CC BY-NC-ND',
  SourceIndicationNonCommercialShareAlike: 'CC BY-NC-SA',
  SourceIndicationNoDerivatives: 'CC BY-ND',
  SourceIndicationShareAlike: 'CC BY-SA',
  Nolicense: 'Alle rettigheder forbeholdes',
};

// Main taxon ranks in acceptedTaxonClassification.ancestorTaxa, worked out
// from sample data (e.g. 500 = Insecta/Aves, 1300 = Corvidae). Ranks not
// listed here (sub-/super-ranks) are left out of the taxonomy line.
const RANKS = {
  100: 'Rige', 200: 'Række', 500: 'Klasse', 900: 'Orden', 1300: 'Familie', 1600: 'Slægt', 2000: 'Art',
};

// ---------------------------------------------------------------------------
// URLs
// ---------------------------------------------------------------------------

export const findPageUrl = (recordId) => `${SITE_BASE}/fund/${encodeURIComponent(recordId)}`;

// arter.dk stores scaled copies next to each photo: name_small.jpg (~50 KB)
// and name_medium.jpg (~400 KB). Originals can be several MB.
export function imageVariant(url, size) {
  if (!url || !/arter\.dk/i.test(url)) return url ?? null;
  const dot = url.lastIndexOf('.');
  if (dot < 0) return url;
  return `${url.slice(0, dot)}_${size}${url.slice(dot)}`;
}

// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

async function getJson(url, { signal } = {}) {
  let res;
  try {
    res = await fetch(url, { signal, headers: { Accept: 'application/json' }, cache: 'no-store' });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ArterApiError('Kunne ikke forbinde til arter.dk.', { cause: err, kind: 'network' });
  }
  if (!res.ok) {
    throw new ArterApiError(`arter.dk svarede med fejl ${res.status}.`, { kind: 'http' });
  }
  try {
    return await res.json();
  } catch (err) {
    throw new ArterApiError('arter.dk sendte et svar, appen ikke kan læse.', { cause: err, kind: 'shape' });
  }
}

/** Newest finds first. Returns mapped finds (see mapLiveRecord). */
export async function fetchLiveRecords(take = LIVE_MAX_TAKE, opts) {
  const n = Math.min(LIVE_MAX_TAKE, Math.max(1, Math.trunc(take)));
  const data = await getJson(`${API_BASE}/live-records?take=${n}`, opts);
  if (!Array.isArray(data)) {
    throw new ArterApiError('Formatet på arter.dk’s fundliste er ændret.', { kind: 'shape' });
  }
  const finds = data.map(mapLiveRecord).filter(Boolean);
  if (data.length > 0 && finds.length === 0) {
    throw new ArterApiError('Formatet på arter.dk’s fundliste er ændret.', { kind: 'shape' });
  }
  return finds;
}

const SEARCH_MAX_TAKE = 500; // the search endpoint accepts at least 500 per page

/**
 * Finds from the last `days` days with the given red-list values and/or of
 * the given taxa (and their subspecies), newest first, via the website's
 * search (GET /Records/search-record-list). Several values of one kind are
 * combined with OR, the two kinds with AND. `byReported` counts the days by
 * report date instead of observation date. Its index lags the live feed by
 * about a day. Returns { finds, total } where total may exceed finds.length.
 */
export async function searchRecentRecords({
  days = 7, redlistValues = [], taxonIds = [], byReported = false, take = SEARCH_MAX_TAKE,
} = {}, opts) {
  const params = new URLSearchParams({
    resultMode: '3',
    includeDescendantTaxons: 'true',
    includeTotalResultCount: 'true',
    orderBy: '1', // newest first
    periodFilterField: byReported ? '2' : '1', // 1 = observation date, 2 = report date
    periodFilterMode: '1', // the last `days` days
    days: String(days),
    enforceMapFilter: 'false',
    hasDistrict: 'true',
    skip: '0',
    take: String(Math.min(SEARCH_MAX_TAKE, take)),
  });
  redlistValues.forEach((v) => params.append('redListStatus', String(v)));
  taxonIds.forEach((id) => params.append('taxaIds', String(id)));
  const data = await getJson(`${API_BASE}/Records/search-record-list?${params}`, opts);
  if (!data || !Array.isArray(data.items)) {
    throw new ArterApiError('Formatet på arter.dk’s søgning er ændret.', { kind: 'shape' });
  }
  const finds = data.items.map(mapSearchRecord).filter(Boolean);
  if (data.items.length > 0 && finds.length === 0) {
    throw new ArterApiError('Formatet på arter.dk’s søgning er ændret.', { kind: 'shape' });
  }
  return { finds, total: num(data.totalCount) ?? finds.length };
}

const SPECIES_RANK = 2000; // RANKS: 2000 = species; subspecies rank higher

/**
 * Species whose Danish or scientific name matches `query`, via the website's
 * taxon search (GET /taxa/search). Higher ranks (genus, family …) are left
 * out, because finds are matched to favourites on the species name.
 */
export async function searchSpecies(query, opts) {
  const params = new URLSearchParams({ searchText: query, take: '25' });
  const data = await getJson(`${API_BASE}/taxa/search?${params}`, opts);
  if (!data || !Array.isArray(data.items)) {
    throw new ArterApiError('Formatet på arter.dk’s artssøgning er ændret.', { kind: 'shape' });
  }
  return data.items
    .filter((t) => (num(t.rank) ?? 0) >= SPECIES_RANK && text(t.scientificName) && !t.isDeleted)
    .map((t) => {
      const group = num(t.speciesGroup) ?? 0;
      return {
        taxonId: num(t.id),
        scientificName: text(t.scientificName),
        vernacularName: text(t.acceptedVernacularName),
        groupName: SPECIES_GROUPS[group] ?? null,
        redlist: redlistByValue(t.administrativeLists?.redlist),
      };
    });
}

const recordCache = new Map(); // recordId -> Promise<raw record>

/** One record from GET /Records/{id}, cached in memory for the session. */
function fetchRecord(recordId) {
  if (!recordCache.has(recordId)) {
    const p = getJson(`${API_BASE}/Records/${encodeURIComponent(recordId)}`).then((raw) => {
      if (!raw || typeof raw !== 'object' || raw.id == null) {
        throw new ArterApiError('Formatet på arter.dk’s funddetaljer er ændret.', { kind: 'shape' });
      }
      return raw;
    });
    p.catch(() => recordCache.delete(recordId)); // let a later open retry
    recordCache.set(recordId, p);
  }
  return recordCache.get(recordId);
}

/** Details for one find. */
export const fetchRecordDetails = (recordId) => fetchRecord(recordId).then(mapDetails);

/**
 * One find by its record id, as the same find object as the live feed, for
 * links to a find (?find=…). The record endpoint has no red-list status, so
 * it comes back as unknown.
 */
export async function fetchFind(recordId) {
  const find = mapSearchRecord(await fetchRecord(recordId));
  if (!find) throw new ArterApiError('Fundet har ingen position.', { kind: 'shape' });
  return find;
}

// ---------------------------------------------------------------------------
// Field mapping
// ---------------------------------------------------------------------------

const toDate = (s) => {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** One item from /live-records -> the app's find object, or null if unusable. */
export function mapLiveRecord(raw) {
  const loc = raw?.publicLocation;
  const lat = num(loc?.latitude);
  const lon = num(loc?.longitude);
  if (raw?.recordId == null || lat == null || lon == null) return null;
  const vernacular = text(raw.speciesVernacularName);
  const scientific = text(raw.speciesScientificName);
  const group = num(raw.speciesGroup) ?? 0;
  const locality = raw.recordLocality ?? {};
  return {
    id: raw.recordId,
    vernacularName: vernacular,
    scientificName: scientific,
    displayName: vernacular ?? scientific ?? 'Ukendt art',
    group,
    groupName: SPECIES_GROUPS[group] ?? 'Ukendt gruppe',
    imageUrl: text(raw.imageUrl),
    observedAt: toDate(raw.observationAt),
    recordedAt: toDate(raw.recordedAt),
    redlist: redlistByValue(raw.redlistStatus),
    userName: text(raw.userName),
    lat,
    lon,
    uncertainty: num(loc.uncertaintyInMeters),
    region: text(locality.region),
    municipality: text(locality.municipality),
    district: text(locality.district),
  };
}

/** One item from the search -> the same find object as mapLiveRecord. Search
 * items look like the details endpoint and carry redlistStatus. */
export function mapSearchRecord(raw) {
  const geo = raw?.geoLocation;
  const lat = num(geo?.latitude);
  const lon = num(geo?.longitude);
  if (raw?.id == null || lat == null || lon == null) return null;
  const vernacular = text(raw.acceptedVernacularName);
  const scientific = text(raw.scientificName);
  const group = num(raw.speciesGroup) ?? 0;
  const photo = (raw.recordMedia ?? []).find((m) => m && text(m.url) && m.type !== 2 && m.type !== 3);
  return {
    id: raw.id,
    vernacularName: vernacular,
    scientificName: scientific,
    displayName: vernacular ?? scientific ?? text(raw.recordName) ?? 'Ukendt art',
    group,
    groupName: SPECIES_GROUPS[group] ?? 'Ukendt gruppe',
    imageUrl: photo ? photo.url : null,
    observedAt: toDate(raw.observationAt),
    recordedAt: toDate(raw.recordedAt),
    redlist: redlistByValue(raw.redlistStatus),
    userName: text(raw.reporter?.name) ?? text(raw.userName),
    lat,
    lon,
    uncertainty: num(geo.uncertaintyInMeters),
    region: null,
    municipality: null,
    district: text(raw.locality), // search items only carry a district-level name
  };
}

const label = (table, v) => (v == null ? null : table[v] ?? `Ukendt (${v})`);

// habitatdirektivet / artsfredningsbekendtgoerelsen were null in every sample;
// accept a string, a list or an object so a filled-in value still shows.
function protectionText(v) {
  if (v == null || v === false) return null;
  if (v === true) return 'Ja';
  if (typeof v === 'string') return text(v);
  if (Array.isArray(v)) return v.map(protectionText).filter(Boolean).join(', ') || null;
  if (typeof v === 'object') {
    const parts = Object.values(v).filter((x) => typeof x === 'string' && x.trim());
    return parts.length ? parts.join(', ') : null;
  }
  return String(v);
}

/** /Records/{id} -> details object. Red-list status is deliberately not read
 * here: it is null in this endpoint, so the live feed's value is used. */
export function mapDetails(raw) {
  const geo = raw.geoLocation ?? {};
  const ancestors = raw.acceptedTaxonClassification?.ancestorTaxa ?? [];
  const media = (raw.recordMedia ?? [])
    // Media type 1 = image, 2 = video, 3 = audio; older photos have type 0.
    .filter((m) => m && text(m.url) && m.type !== 2 && m.type !== 3)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((m) => ({
      url: m.url,
      small: imageVariant(m.url, 'small'),
      medium: imageVariant(m.url, 'medium'),
      rightsHolder: text(m.rightsHolder) ?? text(m.publisher),
      license: m.license ? LICENSES[m.license] ?? m.license : null,
    }));
  const quantity = num(raw.quantity);
  return {
    id: raw.id,
    taxonId: num(raw.taxonId),
    vernacularName: text(raw.acceptedVernacularName),
    scientificName: text(raw.scientificName),
    taxonomicOrder: text(raw.taxonomicOrder),
    taxonomy: ancestors
      .filter((t) => RANKS[t.rank] && t.rank < 2000)
      .map((t) => ({
        rank: RANKS[t.rank],
        name: text(t.taxonCanonicalName),
        vernacular: text(t.taxonVernacularName),
      })),
    observedAt: toDate(raw.observationAt),
    recordedAt: toDate(raw.recordedAt),
    lat: num(geo.latitude),
    lon: num(geo.longitude),
    uncertainty: num(geo.uncertaintyInMeters),
    blurRadius: num(raw.blurRadius),
    blurred: !!raw.isUserBlurred || (num(raw.blurRadius) ?? 0) > 0,
    locality: text(raw.locality),
    quantity: quantity && quantity > 0 ? quantity : null,
    sex: label(SEX, raw.sex),
    lifeStage: label(LIFE_STAGE, raw.lifeStage),
    behavior: label(BEHAVIOR, raw.behavior),
    condition: label(CONDITION, raw.condition),
    habitat: label(HABITAT, raw.habitat),
    substrate: label(SUBSTRATE, raw.substrate),
    description: text(raw.description),
    ecologyDescription: text(raw.ecologyDescription),
    validation: label(VALIDATION_STATUS, raw.validationStatus),
    media,
    reporter: text(raw.reporter?.name) ?? text(raw.userName),
    observers: (raw.observers ?? []).map((o) => text(o?.name)).filter(Boolean),
    habitatsDirective: protectionText(raw.habitatdirektivet),
    protectionOrder: protectionText(raw.artsfredningsbekendtgoerelsen),
  };
}
