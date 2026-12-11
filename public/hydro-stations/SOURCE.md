# shmu-hydro.json — vodomerné stanice SHMÚ

Polohy a hranice stupňov povodňovej aktivity (SPA) pre vrstvu **Vodné toky (SHMÚ)** (`src/data/shmuHydroLayer.js`).

- Zdroj: SHMÚ, hydrologické spravodajstvo na shmu.sk
  - prehľad vodných stavov `https://www.shmu.sk/sk/?page=1&id=hydro_vod_all` (id stanice, meno, tok, kraj),
  - detail stanice `…&station_id=<id>`: súradnice (`center_coord` mapy stanice), región, oblasť,
    „Hranica pre 1./2./3. stupeň PA: … cm".
- Zostavil: `node scripts/build-shmu-hydro-stations.mjs` (jeden dopyt na stanicu, 3 s odstup, poctivý
  User-Agent; medzipamäť `.gev-cache/shmu-hydro-build/`). robots.txt shmu.sk zakazuje `/popups/` a `/data/`
  (mapový GeoJSON staníc) — tie sa nepoužívajú.
- Tvar: `{ "<id>": { name, river, region, area, lat, lon, spa: [1., 2., 3. v cm alebo null] } }`.
- Podmienky: päta shmu.sk — údaje „nesmú byť reprodukované alebo použité iným spôsobom, ako pre vlastnú
  potrebu, bez súhlasu SHMÚ". Použité na rozhodnutie vlastníka OKO (2026-12-11), zapísané v `DATA_SOURCES.md`;
  v aplikácii je SHMÚ uvedený ako zdroj pri vrstve, v karte stanice a v okne Data attribution.
- Hranice SPA sa menia zriedka; zoznam obnoviť raz za pár mesiacov alebo po zmene siete staníc.
