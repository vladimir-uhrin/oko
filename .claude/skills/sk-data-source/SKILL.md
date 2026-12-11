---
name: sk-data-source
description: Preverenie slovenského dátového zdroja pred integráciou — dostupnosť, formát, licencia, podmienky použitia. Použi predtým, než sa čokoľvek zo slovenských zdrojov (SSC, NDS, SHMÚ, ÚGKK, data.slovensko.sk, mestské portály) dostane do kódu.
---

# Preverenie SK zdroja

Slovenské dátové zdroje sú väčšinou webové portály, nie API. Rozdiel medzi
"dá sa to stiahnuť" a "smiem to použiť" je tu zásadný — a väčšinou nie je
napísaný na prvej stránke.

## Postup

### 1. Nájdi, či existuje oficiálna forma
Skús v tomto poradí:
- `data.slovensko.sk` — centrálny register otvorených datasetov
- dokumentácia priamo u prevádzkovateľa (SSC, NDS, SHMÚ, ÚGKK)
- WMS/WMTS `GetCapabilities` endpoint, ak ide o mapovú službu

Ak existuje deklarovaný otvorený dataset alebo mapová služba, použi ju.
Scraping je až posledná možnosť.

### 2. Zisti podmienky použitia
Nájdi a **cituj mi** konkrétnu formuláciu — nie svoj dojem z nej. Zaujíma ma:
- Je dielo označené ako otvorené dáta? Akou licenciou?
- Je povolené automatizované sťahovanie?
- Je povolené ďalšie zobrazovanie a v akom kontexte?
- Vyžaduje sa uvedenie zdroja? V akom znení?

Ak podmienky nie sú nikde uvedené, **to nie je súhlas**. Povedz mi to a nechaj
rozhodnutie na mňa. Nepokračuj v implementácii.

### 3. Odober vzorku
Jeden ručný request. Ukáž mi:
- HTTP status a hlavičky (hlavne cache-control a prípadné rate limit hlavičky)
- orezanú vzorku odpovede
- ako často sa obsah reálne mení (dva requesty s odstupom)

Pri kamerách navyše: sú to JPEG snímky, alebo stream? Aké je rozlíšenie?
Majú súradnice a orientáciu, alebo len názov stanovišťa?

### 4. Zhodnoť záťaž
- Koľko requestov za hodinu by vrstva generovala pri bežnom používaní?
- Je to zdroj financovaný z verejných peňazí s malým serverom? Potom cachuj
  agresívne a pollni menej často, než by si technicky mohol.
- Navrhni konkrétny cache interval a zdôvodni ho.

### 5. Zápis
Až po mojom súhlase:
- riadok do `DATA_SOURCES.md` — zdroj, licencia, podmienky, atribúcia
- poznámka do `docs/SK-NOTES.md` — čo zdroj reálne pokrýva a čo nie

## Známe zdroje a stav

Priebežne dopĺňaj, ako sa veci preveria:

| Zdroj | Čo | Stav preverenia |
|---|---|---|
| zjazdnost.sk (SSC) | kamery na cestách I. triedy | ⚠️ podmienky OK (šírenie povolené s atribúciou, citácia v SK-NOTES Fáza 2), ale zdroj je SEZÓNNY (len zimná údržba) — katalógový scaffold pripravený, vzorka a naplnenie čakajú na zimu |
| NDS | diaľničné kamery | ❌ preverené 2026-08-30 — verejný feed neexistuje; mýtne/ANPR kamery mimo etickej čiary |
| Bratislava (mesto) | mestské kamery | ❌ preverené 2026-08-30 — kamery.bratislava.sk mŕtve, systém je policajný/uzavretý |
| zjazdnostbbrsc.sk | kamery BB kraj | nepreverené |
| SHMÚ opendata.shmu.sk | zrážkový radar (kompozit) | ✅ implementované 2026-08-30 — CC BY 4.0 bez registrácie, ODIM HDF5 á 5 min → vrstva `shmu-radar` (SK-NOTES Fáza 3) |
| SHMÚ portál / Modrá platforma | hydrológia (vodné stavy) | ⚠️ preverené 2026-08-30 — opendata NIE; Modrá platforma: Keycloak login, „Dátové služby" v príprave, bez deklarovanej licencie → neimplementovať, sledovať spustenie |
| SHMÚ portál shmu.sk (HTML) | vodné stavy ~400 staníc, SPA, predpoveď 48 h | ✅ implementované 2026-12-11 na rozhodnutie vlastníka — podmienky „len pre vlastnú potrebu bez súhlasu SHMÚ" zapísané v DATA_SOURCES; robots: `/popups/`, `/data/` NIE (len prehľad a detail stanice); vrstva `shmu-hydro` (SK-NOTES Fáza 3) |
| ČHMÚ opendata.chmi.cz/hydrology/now | vodné stavy ČR (pohraničie: Morava, Dyje, Olše, Bečva) | ✅ preverené 2026-12-11 — CC BY 4.0 („uvedení původu (zdroje ČHMÚ)"), 547 staníc, JSON na stanicu (10-min hodnoty, hodinovo), meta s prahmi SPA → kandidát na pohraničné toky, zatiaľ nenapojené |
| ÚGKK geoportál | ortofoto SR | ✅ preverené 2026-08-30 — WMS, CC BY 4.0, implementované ako stack `ugkk-ortofoto` (docs/SK-NOTES.md, Fáza 1) |
| ÚGKK geoportál | LiDAR DMR 5.0 | čiastočne — CC BY 4.0 download existuje, terrain vyžaduje self-host (SK-NOTES, Fáza 1b); znenie licencie preveriť pri realizácii |
| data.slovensko.sk | register datasetov | čiastočne 2026-11-07 — SPARQL `https://data.slovensko.sk/api/sparql` (DCAT, ~22 800 datasetov) funguje; seizmika len statické mapy Atlasu krajiny SR (seizmické ohrozenie, seizmicita, epicentrá makroseizmicky pozorovaných zemetrasení 1034–1999), žiadny živý katalóg |
| seismology.sk / GFÚ (ÚVZ) SAV | katalóg lokálnych zemetrasení NNSS | ❌ preverené 2026-11-07 — len HTML stránka `/Local_Earthquakes/index_A.php` (dátum, miestny čas, Ml, súradnice a hĺbka v JS mapy), žiadne API ani otvorený dataset; **robots.txt: `Disallow: /Local_Earthquakes`** pre všetkých; podmienky použitia ani licencia nikde (geo.sav.sk má len „©2026 Earth Science Institute of the Slovak Academy of Sciences") → neintegrovať. Medzera: EMSC z 8 overených otrasov NNSS (Ml 1,5–2,5, 9–10/2026) obsahoval len 1 (M2,7 Maďarsko). Jediná cesta = súhlas alebo strojový výstup od SAV (kontakt na stránke: geofseis@savba.sk) — rozhodnutie vlastníka |
| bts.aero /web-kamera/ | letisková kamera BTS (JPEG) | ⚠️ preverené 2026-09-06 — JPEG 1920×1080 (~228 kB) cez Cloudflare, aktuálna snímka á 5 min + hodinový archív 24 h (25 súborov s hashom, cache max-age rok, ETag); robots.txt nezakazuje; data.slovensko.sk nič; sitemap (1 068 URL) NEMÁ všeobecné podmienky použitia ani copyright k obsahu (len B2B obchodné podmienky a ochrana údajov bez zmienky o kamere) → podmienky neuvedené = nie súhlas, čaká na rozhodnutie používateľa; bez súhlasu prevádzkovateľa neintegrovať |

## Čo nikdy

- Neobchádzať robots.txt ani rate limity.
- Nepridávať zdroj, ktorý identifikuje konkrétne osoby alebo vozidlá.
  Kamerový obraz z verejného priestoru je hraničný — zobrazujeme scénu,
  nerobíme z nej vyhľadávanie. Ak ma nejaký zdroj tlačí týmto smerom, zastav sa.
- Nepredpokladať, že "je to na verejnom webe" znamená "smiem to preposielať".
