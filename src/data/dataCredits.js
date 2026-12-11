import * as Cesium from 'cesium';

/**
 * Per-layer data attribution registered into Cesium's credit display.
 *
 * Legal requirement (see DATA_SOURCES.md, findings H10/H11 in
 * every third-party data layer this app can
 * display carries its own license and required attribution — ODbL (OSM
 * datacenters/dams, adsb.lol, Overpass roads), CC BY-NC-SA (TeleGeography
 * cables), NASA FIRMS, CelesTrak, USGS, City of Austin, GBFS operators, OpenSky.
 * The MIT code license does NOT cover this data.
 *
 * These credits are registered ONCE at init as STATIC credits with
 * showOnScreen=false, so they live in the expandable bottom-left "Data
 * attribution" lightbox (Cesium's credit popover) rather than cluttering the
 * on-globe line. Always-present is intentional and reversible: the lightbox is
 * the app's canonical attribution surface and DATA_SOURCES.md is the
 * machine-readable index. Strings are copied verbatim from DATA_SOURCES.md — if
 * you add a data source, add it there AND here.
 */

/**
 * Attribution entries. `html` is the credit markup; keep it minimal and
 * link out where DATA_SOURCES.md provides a canonical URL. Order roughly
 * follows DATA_SOURCES.md (live sources, then bundled snapshots).
 * @type {{ key: string, html: string }[]}
 */
export const DATA_CREDITS = [
  {
    key: 'airport-cameras',
    html: 'Airport live cameras: official <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener">YouTube</a> embedded players — curated streams by <a href="https://www.youtube.com/@SlowTVLive" target="_blank" rel="noopener">SlowTV (Prague)</a> and <a href="https://www.youtube.com/@AirlineVideosLivePlus" target="_blank" rel="noopener">AirlineVideosLive+ (LAX)</a>, plus optional YouTube Data API lookup; provider terms apply',
  },
  {
    key: 'nasa-gibs-overlays',
    html: 'Satellite overlays (sea surface temperature, precipitation, snow cover, aerosol, sea ice): <a href="https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api" target="_blank" rel="noopener">NASA EOSDIS GIBS / Worldview</a> — daily science mosaics (GHRSST MUR, GPM IMERG, MODIS), open NASA data; the day of each mosaic is shown in the layer row',
  },
  {
    key: 'nasa-eonet-volcanoes',
    html: 'Reported volcanic events: <a href="https://eonet.gsfc.nasa.gov/" target="_blank" rel="noopener">NASA EONET</a> — curated event metadata with original source references; not an eruption warning service',
  },
  {
    key: 'osm-volcanoes',
    html: 'Volcano details (elevation, type, status, Wikipedia link): <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> (ODbL 1.0), bundled snapshot of named volcano nodes',
  },
  {
    key: 'nasa-eonet-natural-events',
    html: 'Natural events (storms, floods, landslides, drought, dust, snow, temperature extremes, sea ice, wildfires): <a href="https://eonet.gsfc.nasa.gov/" target="_blank" rel="noopener">NASA EONET</a> — curated event metadata with original source references; not a warning service',
  },
  {
    key: 'wikimedia-earthquake-area-photos',
    html: 'Earthquake area illustrations: <a href="https://commons.wikimedia.org/" target="_blank" rel="noopener">Wikimedia Commons</a> via Wikipedia — individual CC BY / CC BY-SA / CC0 / public-domain licenses, with author, license and file link on each card',
  },
  // ── Live sources ────────────────────────────────────────────────
  {
    key: 'opensky',
    html:
      'Flights: OpenSky Network — Schäfer et al., ' +
      '“Bringing Up OpenSky”, IPSN 2014 · ' +
      '<a href="https://opensky-network.org" target="_blank" rel="noopener">opensky-network.org</a> ' +
      '(non-commercial)',
  },
  {
    key: 'adsblol',
    html:
      'Military flights, aircraft traces &amp; bounded regional flight fallback: ' +
      '<a href="https://adsb.lol" target="_blank" rel="noopener">adsb.lol</a> ' +
      '(ODbL 1.0)',
  },
  {
    key: 'adsblol-hfdl',
    html:
      'Real positions over the oceans (HFDL / ADS-C, 0–60 min old) that re-anchor estimated aircraft: ' +
      '<a href="https://www.adsb.lol/docs/open-data/aircraft-data-links/" target="_blank" rel="noopener">adsb.lol Aircraft Data Links</a> ' +
      '(CC0)',
  },
  {
    key: 'vrs-routes',
    html:
      'Flight routes by callsign for estimated aircraft: ' +
      '<a href="https://github.com/vradarserver/standing-data" target="_blank" rel="noopener">Virtual Radar Server standing-data</a> ' +
      '(CC0)',
  },
  {
    key: 'ourairports',
    html:
      'Airports: ' +
      '<a href="https://ourairports.com" target="_blank" rel="noopener">OurAirports</a> ' +
      '(public domain)',
  },
  {
    key: 'wpi',
    html:
      'Ports: ' +
      '<a href="https://msi.nga.mil" target="_blank" rel="noopener">NGA World Port Index</a> ' +
      '(US gov, public domain)',
  },
  {
    key: 'metar',
    html:
      'METAR: ' +
      '<a href="https://aviationweather.gov" target="_blank" rel="noopener">NOAA Aviation Weather Center</a> ' +
      '(US gov, public domain)',
  },
  {
    // adsb.fi terms: "cite adsb.fi and include a link" — the link is the
    // required form of the attribution, keep it an anchor.
    key: 'adsbfi',
    html:
      'Regional flight fallback (secondary): ' +
      '<a href="https://adsb.fi" target="_blank" rel="noopener">adsb.fi</a> ' +
      '(non-commercial fair use)',
  },
  {
    key: 'aisstream',
    html:
      'Live vessels (AIS): ' +
      '<a href="https://aisstream.io" target="_blank" rel="noopener">AISStream.io</a>',
  },
  {
    key: 'aishub',
    html:
      'Delayed vessels (AIS, ~1–6 min): ' +
      '<a href="https://openwaters.io/ais/" target="_blank" rel="noopener">Open Waters AIS (aiscast)</a> ' +
      'aggregating <a href="https://www.aishub.net" target="_blank" rel="noopener">AISHub</a> and other feeds; ' +
      'per-source attribution shown in the layer row, non-commercial use',
  },
  {
    key: 'mids',
    html:
      'Vessel flag decoding (MID table): ' +
      '<a href="https://github.com/michaeljfazio/MIDs" target="_blank" rel="noopener">michaeljfazio/MIDs</a> ' +
      '(Apache-2.0)',
  },
  {
    key: 'celestrak',
    html:
      'Satellites (TLEs): CelesTrak ' +
      '(<a href="https://celestrak.org" target="_blank" rel="noopener">celestrak.org</a>), ' +
      'Dr. T.S. Kelso',
  },
  {
    key: 'launch-library-2',
    html:
      'Space mission launch, payload &amp; recovery metadata: ' +
      '<a href="https://ll.thespacedevs.com/docs/" target="_blank" rel="noopener">Launch Library 2 — The Space Devs</a> ' +
      '(API documentation and rate limits)',
  },
  {
    key: 'usgs',
    html: 'Earthquakes: Data courtesy of the U.S. Geological Survey (catalog, PAGER, Did You Feel It?, ShakeMap)',
  },
  {
    key: 'pb2002-plates',
    html: 'Tectonic plate boundaries: Peter Bird (2003), PB2002, '
      + '<a href="https://doi.org/10.1029/2001GC000252" target="_blank" rel="noopener">doi:10.1029/2001GC000252</a> · GeoJSON by Hugo Ahlenius, Nordpil '
      + '(<a href="https://github.com/fraxen/tectonicplates" target="_blank" rel="noopener">fraxen/tectonicplates</a>, '
      + '<a href="https://opendatacommons.org/licenses/by/1-0/" target="_blank" rel="noopener">ODC-By 1.0</a>)',
  },
  {
    key: 'emsc',
    html: 'Earthquake catalog: <a href="https://www.emsc-csem.org" target="_blank" rel="noopener">EMSC/CSEM</a> · '
      + '<a href="https://www.seismicportal.eu/fdsn-wsevent.html" target="_blank" rel="noopener">SeismicPortal</a> '
      + '(<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>; normalized and associated by OKO)',
  },
  {
    key: 'overpass',
    html:
      'Road geometry (traffic): ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(ODbL 1.0)',
  },
  {
    key: 'military-installations-osm',
    html:
      'Mapped installation context: ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(ODbL 1.0; incomplete mapped context)',
  },
  {
    key: 'cockpit-place-osm',
    html:
      'Cockpit place context: ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      'via Nominatim (ODbL 1.0)',
  },
  {
    key: 'open-meteo',
    html:
      'Cockpit current conditions: ' +
      '<a href="https://open-meteo.com/en/licence" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a> ' +
      '(CC BY 4.0)',
  },
  {
    key: 'google-news-rss',
    html:
      'Cockpit regional headlines: ' +
      '<a href="https://policies.google.com/terms" target="_blank" rel="noopener">Google News RSS</a> ' +
      '(location-matched article links; publisher terms apply)',
  },
  {
    key: 'gdelt',
    html:
      'Cockpit regional headlines &amp; the open-source situation feed (Gulf): ' +
      '<a href="https://www.gdeltproject.org/about.html" target="_blank" rel="noopener">GDELT Project</a> ' +
      '(aggregated open-news article links — OKO links out, publisher terms apply)',
  },
  {
    key: 'austin-cctv',
    html:
      'CCTV cameras &amp; frames: City of Austin, TX — ' +
      '<a href="https://data.austintexas.gov" target="_blank" rel="noopener">data.austintexas.gov</a>',
  },
  {
    key: 'caltrans-cctv',
    html:
      'CCTV cameras &amp; frames (California): Caltrans — ' +
      '<a href="https://cwwp2.dot.ca.gov/" target="_blank" rel="noopener">cwwp2.dot.ca.gov</a>',
  },
  {
    key: 'tfl-cctv',
    html:
      'CCTV cameras &amp; frames (London): ' +
      '<a href="https://tfl.gov.uk/info-for/open-data-users/" target="_blank" rel="noopener">Powered by TfL Open Data</a>. ' +
      'Contains OS data © Crown copyright and database rights.',
  },
  {
    key: 'gbfs',
    html: 'Bikeshare availability: GBFS operator feeds (e.g. Austin BCycle)',
  },
  {
    key: 'radio-browser',
    html:
      'Internet-radio station directory: ' +
      '<a href="https://www.radio-browser.info/" target="_blank" rel="noopener">Radio Browser</a> ' +
      '(public domain; audio delivered directly by each broadcaster)',
  },
  {
    key: 'reearth-terrain',
    html:
      'Terrain (keyless globe stacks): ' +
      '<a href="https://terrain.reearth.land" target="_blank" rel="noopener">Re:Earth Terrain</a> / ' +
      'Mapterhorn (CC BY 4.0) / EGM2008 (NGA)',
  },
  {
    key: 'ugkk-ortofoto',
    html:
      'SK Orto map stack: Ortofotomozaika SR © ' +
      '<a href="https://www.gku.sk" target="_blank" rel="noopener">GKÚ Bratislava</a>, NLC ' +
      '(CC BY 4.0)',
  },
  {
    // Stadia vyžaduje atribúciu dát, štýlu aj softvéru za nimi — všetky tri
    // sú tu menovite. Nie je to voliteľná zdvorilosť, je to podmienka použitia.
    key: 'stadia-dark',
    html:
      'Stadia Dark map stack: © ' +
      '<a href="https://stadiamaps.com/" target="_blank" rel="noopener">Stadia Maps</a> © ' +
      '<a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> © ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
  },
  {
    key: 'shmu-radar',
    html:
      'Zrážkový radar: ' +
      '<a href="https://opendata.shmu.sk" target="_blank" rel="noopener">SHMÚ — opendata.shmu.sk</a> ' +
      '(CC BY 4.0)',
  },
  {
    key: 'opera-radar',
    html:
      'Radar Európa: ' +
      '<a href="https://www.eumetnet.eu/observations/weather-radar-network/" target="_blank" rel="noopener">EUMETNET OPERA</a> ' +
      '(CC BY 4.0) cez <a href="https://meteogate.eu" target="_blank" rel="noopener">MeteoGate</a> Open Radar Data',
  },
  {
    key: 'shmu-stations',
    html:
      'Merania staníc: ' +
      '<a href="https://opendata.shmu.sk" target="_blank" rel="noopener">SHMÚ — opendata.shmu.sk</a> (CC BY 4.0) · polohy ' +
      '<a href="https://oscar.wmo.int/surface" target="_blank" rel="noopener">WMO OSCAR</a> a ' +
      '<a href="https://www.geonames.org" target="_blank" rel="noopener">GeoNames</a> (CC BY 4.0)',
  },
  {
    key: 'shmu-hydro',
    html:
      'Vodné stavy a stupne povodňovej aktivity: ' +
      '<a href="https://www.shmu.sk/sk/?page=1&amp;id=hydro_vod_all" target="_blank" rel="noopener">SHMÚ — hydrologické spravodajstvo</a> ' +
      '(operatívne údaje bez korekcie)',
  },
  {
    key: 'shmu-warnings',
    html:
      'Výstrahy: ' +
      '<a href="https://www.shmu.sk/sk/?page=987" target="_blank" rel="noopener">SHMÚ</a> (CC BY 4.0) cez ' +
      '<a href="https://meteoalarm.org" target="_blank" rel="noopener">MeteoAlarm</a> · okresy ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(ODbL 1.0) cez geoBoundaries',
  },
  // ── Bundled snapshots ───────────────────────────────────────────
  {
    key: 'datacenters',
    html:
      'Datacenters: ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(ODbL 1.0)',
  },
  {
    key: 'dams',
    html:
      'Dams: ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(ODbL 1.0) + Open Infrastructure Map',
  },
  {
    key: 'danube-centerline',
    html:
      'Danube centreline (orienting moored vessels upstream): ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(ODbL 1.0, snapshot 2026-09-27)',
  },
  {
    key: 'power-grid',
    html:
      'Power grid ≥ 220 kV, Europe and Asia (static snapshot built from OpenStreetMap; snapshot date shown on the card — not live; ' +
      'without a snapshot the bundled Slovak extract of 2026-08-30 is drawn and labelled): ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>, via the Overpass API)',
  },
  {
    key: 'power-plants',
    html:
      'Power plants ≥ 100 MW (static snapshot, as of 2021 — not a live register; verified later closures and upgrades are marked on the card): ' +
      '<a href="https://datasets.wri.org/dataset/globalpowerplantdatabase" target="_blank" rel="noopener">WRI Global Power Plant Database 1.3.0</a> ' +
      '(<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>)',
  },
  {
    key: 'power-market',
    html:
      'Electricity day-ahead prices (SK, CZ, HU, AT, PL, DE-LU) and Slovak generation by source: ' +
      '<a href="https://www.energy-charts.info/" target="_blank" rel="noopener">Energy-Charts.info</a> (Fraunhofer ISE), data ENTSO-E and EPEX SPOT — ' +
      'generation and the AT/CZ/HU/DE-LU prices <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> ' +
      '(prices via Bundesnetzagentur | SMARD.de); SK prices are offered by the source for private use only — the card says so',
  },
  {
    key: 'power-flows',
    html:
      'Cross-border physical electricity flows (15-minute values per border, not per line): ' +
      '<a href="https://www.energy-charts.info/" target="_blank" rel="noopener">Energy-Charts.info</a> (Fraunhofer ISE), data ENTSO-E Transparency Platform ' +
      '(<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>)',
  },
  {
    key: 'firms',
    html:
      'Active fires: NASA FIRMS — we acknowledge the use of data and/or imagery ' +
      'from NASA’s Fire Information for Resource Management System ' +
      '(<a href="https://earthdata.nasa.gov/firms" target="_blank" rel="noopener">earthdata.nasa.gov/firms</a>), ' +
      'part of NASA’s Earth Observing System Data and Information System (EOSDIS)',
  },
  {
    key: 'telegeography',
    html:
      'Submarine cables: © TeleGeography — ' +
      '<a href="https://www.submarinecablemap.com" target="_blank" rel="noopener">submarinecablemap.com</a> ' +
      '(CC BY-NC-SA 3.0 — NonCommercial)',
  },
  {
    key: 'shipping-lanes',
    html:
      'Shipping lanes: ' +
      '<a href="https://github.com/newzealandpaul/Shipping-Lanes" target="_blank" rel="noopener">Global Shipping Lanes</a> ' +
      '— P. Benden, derived from the CIA World Oceans map ' +
      '(<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, modified)',
  },
  {
    key: 'ship-density',
    html:
      'Historical ship density 2015–2021: ' +
      '<a href="https://datacatalog.worldbank.org/search/dataset/0037580/Global-Shipping-Traffic-Density" target="_blank" rel="noopener">World Bank / IMF Global Shipping Traffic Density</a> ' +
      '(<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>, downsampled to 0.25° — modelled, not live)',
  },
  {
    key: 'gfw-presence',
    html:
      'Satellite AIS vessel presence (delayed ~4 days, hourly 0.01° cells): ' +
      '<a href="https://globalfishingwatch.org" target="_blank" rel="noopener">Powered by Global Fishing Watch.</a> ' +
      '(<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a>, 4Wings public-global-presence — delayed, not live)',
  },
  {
    key: 'gfw-sar',
    html:
      'Radar ship detections (Sentinel-1 SAR, last pass in 10 days, 0.01° cells, incl. vessels without AIS): ' +
      '<a href="https://globalfishingwatch.org" target="_blank" rel="noopener">Powered by Global Fishing Watch.</a> ' +
      'Contains modified Copernicus Sentinel data ' + new Date().getUTCFullYear() + '. ' +
      '(<a href="https://creativecommons.org/licenses/by-nc/4.0/" target="_blank" rel="noopener">CC BY-NC 4.0</a>, 4Wings public-global-sar-presence — delayed, not live)',
  },
  {
    key: 'gas-flows',
    html:
      'Gas flows at interconnection points (physical flow per gas day, provisional, published the next morning): ' +
      '<a href="https://transparency.entsog.eu/" target="_blank" rel="noopener">ENTSOG Transparency Platform</a> ' +
      '(Terms and Conditions of Use — source and download date cited on the card; station coordinates approximate)',
  },
  {
    key: 'gas-pipelines',
    html:
      'Gas transmission pipelines, EU and former USSR (static snapshot built from OpenStreetMap; snapshot date shown on the card — not live): ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>, via the Overpass API; ' +
      'operator, diameter and status as mapped — completeness varies by country)',
  },
  {
    // Vlastný záznam, nie dodatok k plynovému: ropný snímok je samostatná
    // databáza (vlastný dotaz, vlastný súbor, vlastná trasa). Podľa ODbL sú
    // dve databázy vedľa seba Collective Database vyňatá §4.5(a) — zlúčené by
    // boli Derivative Database s ťažšími povinnosťami.
    key: 'oil-pipelines',
    html:
      'Crude oil trunk pipelines, worldwide (static snapshot built from OpenStreetMap; snapshot date shown on the card — not live): ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>, via the Overpass API; ' +
      'refined-product and gathering lines excluded — completeness varies by country)',
  },
  {
    // UKRAJINA podklad (2026-09-19, etapa 1): vlastný snímok a vlastný súbor —
    // tretia OSM databáza vedľa plynovodov a ropovodov, opäť Collective Database.
    key: 'ukraine-base',
    html:
      'Ukraine base map — settlements, roads, rivers and oblast boundaries (static snapshot built from OpenStreetMap; snapshot date shown in the UKRAINE panel — not live): ' +
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a> ' +
      '(<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>, via the Overpass API; ' +
      'place names transliterated BGN/PCGN where OSM has no name:en — completeness varies)',
  },
  {
    key: 'oil-prices',
    html:
      'Crude oil, natural gas, gasoline &amp; diesel prices (front-month ≈ spot) and EUR/USD: ' +
      '<a href="https://finance.yahoo.com" target="_blank" rel="noopener">Yahoo Finance</a> ' +
      '(BZ=F, CL=F, NG=F, RB=F, HO=F, EURUSD=X — near real-time, ~15 min delayed; personal, non-commercial use)',
  },
  {
    key: 'air-density',
    html:
      'Historical air-traffic density (one day): ' +
      '<a href="https://github.com/adsblol/globe_history_2026" target="_blank" rel="noopener">adsb.lol globe_history</a> — adsb.lol feeders ' +
      '(<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a> / CC0, 10-s samples counted into 0.25°, ocean coverage gaps bridged along great circles — modelled, not live)',
  },
  {
    key: 'flag-icons',
    html:
      'Country flags: <a href="https://github.com/lipis/flag-icons" target="_blank" rel="noopener">flag-icons</a> ' +
      '(MIT, ISO 3166-1 set bundled)',
  },
  {
    key: 'wikimedia-airport-photos',
    html:
      'Airport photos: <a href="https://commons.wikimedia.org/" target="_blank" rel="noopener">Wikimedia Commons</a> via the Wikipedia API — ' +
      'each image under its own free licence (CC BY / CC BY-SA / public domain), author and licence shown under the photo',
  },
  {
    key: 'planespotters',
    html:
      'Aircraft photos: <a href="https://www.planespotters.net/" target="_blank" rel="noopener">Planespotters.net</a> Photo API — ' +
      '© the credited photographers; each thumbnail links to its photo page',
  },
];

/**
 * Conditional credits — registered via `registerDynamicCredit` only when the
 * corresponding capability actually activates (deliberately NOT part of
 * DATA_CREDITS, which is always-on). TomTom terms require attribution when
 * their flow data is displayed; keyless installs never show it, so the
 * credit only appears once live traffic-flow mode activates.
 * @type {{ key: string, html: string }}
 */
export const TOMTOM_CREDIT = {
  key: 'tomtom',
  html:
    'Traffic flow data © ' +
    '<a href="https://www.tomtom.com" target="_blank" rel="noopener">TomTom</a>',
};

/** Registered when the first Natural Earth region outline resolves (public
 * domain — no attribution required; credited as a courtesy). */
export const NATURAL_EARTH_CREDIT = {
  key: 'natural-earth',
  html:
    'Physical region boundaries from ' +
    '<a href="https://www.naturalearthdata.com" target="_blank" rel="noopener">Natural Earth</a> (public domain)',
};

/** @type {Set<string>} Keys of dynamic credits already registered this session. */
const _dynamicCreditKeys = new Set();

/**
 * Register a conditional credit at the moment its data source activates.
 * Idempotent per `credit.key`; lands in the same "Data attribution" popover
 * as the static credits (showOnScreen=false).
 * @param {Cesium.Viewer} viewer — the initialized Cesium viewer
 * @param {{ key: string, html: string }} credit — e.g. `TOMTOM_CREDIT`
 * @returns {boolean} True when the credit is (now) registered.
 */
export function registerDynamicCredit(viewer, credit) {
  const creditDisplay = viewer?.creditDisplay;
  if (!creditDisplay || typeof creditDisplay.addStaticCredit !== 'function') {
    return false;
  }
  if (!credit?.key || !credit?.html) return false;
  if (_dynamicCreditKeys.has(credit.key)) return true;
  creditDisplay.addStaticCredit(new Cesium.Credit(credit.html, false));
  _dynamicCreditKeys.add(credit.key);
  return true;
}

/**
 * Register every per-layer data credit into the viewer's credit display.
 * Idempotent: safe to call once at init. Credits are static and always
 * present in the "Data attribution" popover.
 * @param {Cesium.Viewer} viewer — the initialized Cesium viewer
 */
export function registerDataCredits(viewer) {
  const creditDisplay = viewer?.creditDisplay;
  if (!creditDisplay || typeof creditDisplay.addStaticCredit !== 'function') {
    return;
  }
  for (const { html } of DATA_CREDITS) {
    // showOnScreen=false → lives in the expandable "Data attribution" popover,
    // not the on-globe credit line.
    creditDisplay.addStaticCredit(new Cesium.Credit(html, false));
  }
}
