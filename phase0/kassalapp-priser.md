# Kassalapp: formprøve og dekningsmåling for ordinære priser (2026-12-15)

Kjørt av Claude 2026-12-15 mot `https://kassal.app/api/v1` med nøkkelen som nettverkshemmelighet (proxyen satte den; den er ikke sett, skrevet eller logget). **Bare aggregater og feltbeskrivelser her; ingen rådata, produktnavn, strekkoder eller priser i repoet.** Vilkår: `docs/kassalapp-vilkar.md`.

## Kall

| | Antall |
| --- | --- |
| Formprøve (søk, strekkodeoppslag, `prices-bulk`) | 3 |
| Feil i vår adresse (`exclude_without_ean=true` gir `422`; Kassalapp vil ha `1`). Rettet i koden | 1 |
| Et kall der prøveskriptet avsluttet før svaret ble lest (feil i skriptet: en `unref`-timer holdt ikke prosessen i live; i serveren holder HTTP-serveren den i live) | 1 |
| Dekningsmåling: én runde med appens egen innsamler (`server/prices/collector.ts`), 29 søk | 29 |
| **Totalt** | **34** (av høyst 60), minst 1,1 s mellom kall, ingen `429` eller `403` |

Svarhodene: `X-RateLimit-Limit: 60`, `X-Quota-Limit: 10000`, `X-Quota-Reset: 2027-01-01T00:00:00+01:00`. Kontoen er **Hobby** (`meta.is_premium: false` fra `prices-bulk`). Etter målingen var 9966 av 10 000 kall igjen denne måneden.

## Feltform (formprøve)

- `GET /products?search=…&size=100`: `data[]` med `id` (tall), `name`, `brand`, `vendor`, `ean` (tekst), `url`, `image`, `category[]`, `description`, `ingredients`, `is_medicine` (ja/nei), `current_price` (tall, NOK), `current_unit_price`, `weight` (tall), `weight_unit` (tekst), `store` (`name`, `code`, `url`, `logo`), `price_history[]` (`price`, `date`, høyst 25), `allergens[]`, `nutrition[]`, `labels[]`, `created_at`, `updated_at`; `links.next` (null når det ikke er flere sider) og `meta`. Datoene er ISO-tid i UTC med mikrosekunder.
- Søket på «spagetti»: 78 rader, 19 med `store: null` (leverandørdata uten pris). Av de 59 med prishistorikk var historikken **nyeste først i alle 59**, og `updated_at` var **en annen dag enn nyeste prisdato i 31 av 59**. Kassalapp sier selv at `updated_at` ikke skal brukes til ferskhet (`docs/kassalapp-vilkar.md` § 6). Vi bruker derfor `price_history[0].date` (nyeste kontroll), ikke `updated_at` som oppgaven sa.
- `GET /products/ean/{ean}`: `data.products[]` per kjede med `current_price` som objekt (`price`, `unit_price`, `date`), pluss `price_history[]`.
- `POST /products/prices-bulk`: `data[]` med `ean`, `name`, `weight`, `weight_unit`, `stores[]` (`store`, `name`, `current_price` som tekst, `last_checked`) og `price_history[]` (med `store`); `meta` (`requested_eans`, `found_products`, `days_included`, `is_premium`). Ikke brukt i koden ennå (se «Ikke prøvd»).
- `exclude_without_ean` krever `1`/`0`, ikke `true`.

## Dekningsmåling

Metode: én runde med innsamleren mot et midlertidig lager (ikke i repoet), ett søk per søkeord i `src/data/price-map.json` (29 unike for 30 katalogvarer), bare første side (høyst 100 rader). Deretter `npm run priser:dekning -- --dato 2026-12-15` mot lageret, etter at ordreglene var strammet inn (hele ord, se under). Kurasjonen er et KI-utkast; **ingen strekkode er godkjent**, så alle tall under er forslag til kontroll, ikke priser appen bruker.

**Rader:** 1719 i svarene: 1520 lagret, 8 var samme oppføring i to søk, og 191 ble ikke lagret (andre kjeder som Engrosnett og Fudi, rader uten pris eller dato, legemidler). **19 av 29 søk hadde flere enn 100 treff** og ble avkortet; varer som bare finnes på side 2 og videre, er ikke sett.

Lagrede rader per kjede etter alder på prisen (alle treff på søkeordene, ikke bare relevante varer):

| Kjede | Rader | ≤ 14 d | 15–365 d | > 365 d | Uten vekt fra Kassalapp |
| --- | --- | --- | --- | --- | --- |
| Meny | 486 | 134 | 99 | 253 | 187 |
| Spar | 283 | 103 | 49 | 131 | 74 |
| Joker | 183 | 70 | 37 | 76 | 40 |
| Bunnpris | 74 | 53 | 9 | 12 | 74 |
| Oda | 145 | 97 | 8 | 40 | 23 |
| Kiwi | 104 | 5 | 1 | 98 | 104 |
| Rema 1000 | 50 | 0 | 0 | 50 | 50 |
| Coop | 195 | 0 | 0 | 195 | 195 |

747 av 1520 rader manglet vekt; for 541 av dem kunne pakningen leses av navnet (`sizeFromName`).

Per kjede og katalogvare (30 varer), med reglene i mappingfilen:

| Kjede | Godkjent fersk | Godkjent estimat | Mangler | Forslag med riktig pakning, fersk | … bare gammel pris | Bare forslag med feil/ukjent pakning |
| --- | --- | --- | --- | --- | --- | --- |
| Meny | 0 | 0 | 30 | 11 | 3 | 15 |
| Spar | 0 | 0 | 30 | 9 | 3 | 17 |
| Joker | 0 | 0 | 30 | 8 | 4 | 13 |
| Bunnpris | 0 | 0 | 30 | 5 | 2 | 12 |
| Oda | 0 | 0 | 30 | 8 | 2 | 15 |
| Kiwi | 0 | 0 | 30 | 0 | 10 | 15 |
| Rema 1000 | 0 | 0 | 30 | 0 | 3 | 11 |
| Coop | 0 | 0 | 30 | 0 | 12 | 16 |

Per katalogvare: **13 av 30** har minst ett ferskt forslag med riktig pakning i minst én av Meny, Spar, Joker, Bunnpris og Oda; **4 av 30** har det i alle fem. Rema 1000, Coop og Kiwi har ingen ferske forslag (som i fase 0, `RESULTS.md` § 1).

## Hva dette betyr

- **Appen får ingen Kassalapp-priser nå.** Ingen kobling er godkjent av en person (regelen er at KI ikke godkjenner). Med dagens forslag kunne en redaktør godkjenne opptil 11 varer for Meny og 8–9 for Spar, Joker og Oda; det er under halvparten av 30, så **ingen kjede ville kunne velges** som «butikk med ekte pris» (`MIN_FRESH_SHARE` = 0,5 i `src/prices/client.ts`).
- **Største hull er pakningen:** demokatalogen har pakninger som ikke finnes slik i butikk (f.eks. «Poteter 1,5 kg», «Gul løk 3-pk», «Paprika 3-pk», «Purre 1 stk»), og frukt og grønt selges ofte per kg eller stykk hos Kassalapp. Kravet er nøyaktig pakning (ellers blir kurvsummen feil), så disse går til kontroll. Tiltak (redaktør/eier): legg til katalogvarer i ekte størrelser (med demopris og næring, CLAUDE.md), eller sett `tolerancePct` i mappingfilen der et avvik er akseptabelt.
- **Søkene er avkortet** for 19 av 29 varer. Tiltak: smalere søkeord, søk per kjede for de fem ferske kjedene (ca. 150 kall per runde), eller `prices-bulk` for godkjente strekkoder (ett kall per 100 strekkoder).
- **Ordreglene** var for vide i første utkast: «spagetti» traff «spagettisaus». Nå må ord stå som hele ord (`a|b` for alternativer). Ikke kontrollert manuelt.

## Begrensninger

1. Én kjøring på én dag. Hvor ofte Kassalapps «ferske» priser faktisk oppdateres, er ikke målt over tid.
2. Ingen manuell kontroll av forslagene. «Riktig pakning» er bare at størrelse og enhet stemmer med katalogvaren.
3. Prisene er ikke sammenlignet med hyllepris eller kvittering.
4. Kjedepris, ikke per utsalg; Coop er én kode for alle formater.

## Ikke prøvd

- `prices-bulk` i innsamleren (bare formen er sett; `stores[].store` er ikke kontrollert mot kjedekodene).
- Flere sider per søk, og søk per kjede.
- Henting over flere døgn, kvoten over en hel måned, og oppførselen ved `429 monthly_quota_exceeded` (gjelder fra 2027-01-01).
