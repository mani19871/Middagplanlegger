# Kassalapp: vilkår for bruk av ordinære priser

Lest **2026-12-15** av Claude (KI-utkast, ikke juridisk vurdering). Kildene er Kassalapps egne offentlige sider. Sitatene er gjengitt ordrett (norsk fra FAQ-en, engelsk fra `llms.txt`/`ai.txt`). Der noe ikke står, skriver vi «ikke dokumentert». **Anbefaling: la en jurist lese vilkårene og Bedrift-avtalen før appen tar betalt eller åpnes for alle, og be Kassalapp bekrefte punktene merket «avklar» skriftlig (epost@kassal.app).**

## Kilder

| Kort | Adresse | Lest |
| --- | --- | --- |
| FAQ | https://kassal.app/api/faq (Kassalapp kaller den «Full FAQ and usage terms … Authoritative details on permitted use») | 2026-12-15 |
| llms | https://kassal.app/llms.txt | 2026-12-15 |
| ai | https://kassal.app/ai.txt | 2026-12-15 |
| pris | https://kassal.app/pris og https://kassal.app/api (prisboksene) | 2026-12-15 |
| abonner | https://kassal.app/subscribe | 2026-12-15 |
| spek | https://kassal.app/docs/api.json (OpenAPI; `info` har ingen lisens- eller vilkårsfelt) | 2026-12-15 |
| svar | Svarhoder fra API-et i formprøven 2026-12-15 (3 kall, `phase0/kassalapp-priser.md`) | 2026-12-15 |

Det finnes ingen egen side med bruksvilkår for Hobby (`/vilkar`, `/terms` og `/privacy` gir 404). Vilkårene for Bedrift *«vises i sin helhet når du bestiller»* (FAQ, «Hvilke vilkår gjelder for Bedrift?»); dem har vi **ikke sett**.

## Kort svar

| Spørsmål | Hva kildene sier | Status |
| --- | --- | --- |
| Liten lukket pilot uten betaling | Tillatt på Hobby, så lenge piloten ikke tjener penger | Dokumentert, med vilkår (se 1) |
| Senere åpen tjeneste med abonnement eller annonser | Krever Bedrift (750 kr/mnd eks. mva.) | Dokumentert |
| Lagring av priser | Tillatt på begge nivåer | Dokumentert |
| Hvor lenge priser kan lagres | Ingenting står | **Ikke dokumentert** (avklar) |
| Kreditering | Ikke et krav; lenke til kassal.app «alltid velkommen» | Dokumentert |
| Kallgrenser | Hobby: 60 kall/min og 10 000 kall/mnd per konto; Bedrift: ingen | Dokumentert, bekreftet av svarhodene |
| Vise prisen som «ordinær pris» med kilde og dato | Prisene er kjedepriser fra nettbutikker, ikke kampanje- eller medlemspriser; datoen skal sjekkes og gamle priser skal ikke kalles dagens | Dokumentert som kildens beskrivelse; selve ordet «ordinær pris» er ikke nevnt |
| Videreformidling av rådata | Ikke som åpen nedlasting | Dokumentert |

**Konklusjon for trinn 1:** vilkårene tillater slik vi leser dem en lukket pilot **uten betaling og uten inntekter**, med lagring på egen server. Det er eierens avgjørelse om piloten oppfyller det. Før appen tar betalt, viser annonser eller brukes internt i en bedrift som kommersiell tjeneste, må kontoen ha Bedrift. Lagringstid og om AVVR AS sin pilot regnes som kommersiell, er ikke dokumentert og bør avklares skriftlig med Kassalapp.

## 1. Tillatt bruk: lukket pilot og senere åpen tjeneste

- Hobby er gratis og ikke-kommersielt: *«Hobby is free for noncommercial use, including private tools, student projects, research and publicly available apps or websites without revenue.»* (llms, «Pricing and permitted use»)
- Hva som er kommersielt: *«Enkelt forklart: tjener du penger på det, er det kommersielt. Det inkluderer betalte apper og abonnementer, annonsefinansierte tjenester, betalt rådgivning eller analyse, og bruk internt i en bedrift. Da trenger du Bedrift.»* (FAQ, «Hva regnes som kommersiell bruk?»)
- Gratis og offentlig: *«En gratis app eller nettside uten inntekter, et hobbyprosjekt, et privat verktøy eller et studentprosjekt kan bruke Hobby, også når det er offentlig tilgjengelig. Begynner prosjektet å tjene penger, bytter du til Bedrift.»* (FAQ, samme sted)
- Testing før lansering: *«Kan jeg bygge og teste på Hobby før jeg lanserer? Ja. Utvikle og test på Hobby så lenge du vil. Når tjenesten går i produksjon og tar betalt, må kontoen ha Bedrift.»* (FAQ)
- Prisboksen sier om Hobby: *«tiltenkt hobbyprosjekter, studenter og hackathons»*, *«Ingen kommersiell bruk»* (pris).
- Bedrift: *«Commercial use requires Bedrift: 750 NOK/month or 9,000 NOK/year excluding VAT.»* (llms). *«Ingen bindingstid … Oppsigelsestiden er 30 dager»* (FAQ). Avtalepart er *«Liseth Solutions, som eier og drifter Kassalapp»*, og avtalen har *«konfidensialitet rundt avtalen»* (FAQ, «Hvilke vilkår gjelder for Bedrift?»).
- Dataprodukter: *«Bedrift dekker egne apper og tjenester for sluttbrukere, intern analyse og publiserte artikler og rapporter med aggregert statistikk og kildehenvisning til Kassalapp. Lager du dataprodukter som selges eller lisensieres til andre, trenger du en egen datalisens.»* (FAQ). Husvett er en tjeneste for sluttbrukere, ikke et dataprodukt; vi selger ikke prisdata.

**Hva dette betyr for oss (ikke juridisk tolkning):**
- **Lukket pilot:** dekket av Hobby **hvis** piloten ikke tar betalt og ikke har inntekter (pilotsjekklisten A6: betaling i piloten er ikke avgjort, anbefalt nei). Om en pilot drevet av et aksjeselskap (AVVR AS) regnes som *«bruk internt i en bedrift»*, er **ikke dokumentert**: piloten er for eksterne familier, ikke intern bruk, men Kassalapp sier ikke noe om det tilfellet. **Avklar med Kassalapp.**
- **Åpen tjeneste med abonnement (plan.md, fase 3) eller annonser:** krever Bedrift. Bedrift-vilkårene har vi ikke sett.
- Kontoen nøkkelen hører til, er **Hobby** (svarhodene `X-Quota-Limit: 10000` og `X-RateLimit-Limit: 60`, og `meta.is_premium: false` fra `prices-bulk`, 2026-12-15). Hvem som eier kontoen, vet vi ikke; AVVR AS bør være kontoeier (pilotsjekklisten A1).

## 2. Lagring av priser

- *«Kan jeg lagre eller cache dataene på min egen server? Ja, både på Hobby og Bedrift. Vi anbefaler at du cacher svarene i seks timer. Prisene oppdateres én gang i døgnet, så hyppigere oppslag gir deg ikke nyere data, bare mer trafikk.»* (FAQ)
- *«Local storage and caching are allowed on both tiers; caching for six hours is recommended.»* (llms)
- *«You may store and cache data locally under the applicable terms.»* (ai)
- **Hvor lenge:** **ikke dokumentert.** Ingen av sidene setter en grense eller sier at data skal slettes. Vi velger selv en kort oppbevaringstid (`PRICE_RETENTION_DAYS`, standard 30 dager etter at vi sist fikk raden fra Kassalapp) til Kassalapp har svart. **Avklar.**
- Historiske uttrekk utenom API-et er noe annet: *«Uttrekk skal aldri publiseres videre som rådata.»* (FAQ). Vi bruker ikke uttrekk.

## 3. Videreformidling

- *«Kan jeg publisere hele datasettet videre? Nei. Bruk dataene i din egen tjeneste så mye du vil, men ikke legg ut rå-uttrekk av produktdatabasen eller prishistorikken som åpen nedlasting.»* (FAQ)
- *«Data may be used in your own service under the applicable tier, but raw product database or price history dumps must not be published as open downloads. Public text pages and MCP access do not grant additional reuse rights.»* (llms)

**For oss:** `GET /api/priser` gir bare de priser appen trenger (godkjent katalogvare, kjede, beløp, dato), ikke Kassalapps produktnavn, beskrivelser, bilder, allergener eller prishistorikk, og høyst et fast antall rader. Det er ikke en «åpen nedlasting» av databasen slik vi leser det, men endepunktet er anonymt; om Kassalapp ser det slik, er **ikke dokumentert**. Ingen rådata lagres i repoet.

## 4. Kreditering

- *«Må jeg kreditere Kassalapp? Nei, det er ikke et krav. Men en lenke til kassal.app i appen eller på nettsiden din er alltid velkommen.»* (FAQ)
- *«Attribution is appreciated but not required.»* (llms, ai)
- *«Link to the canonical HTML product or store page when citing information so readers can check it.»* (ai). Dette gjelder sitering av opplysninger; vi lenker til kassal.app, ikke til enkeltprodukter.
- Publiserte rapporter med aggregert statistikk på Bedrift nevner *«kildehenvisning til Kassalapp»* (FAQ, se 1).

**For oss:** appen skriver «Kilde: Kassalapp (kassal.app)» og prisdatoen ved hver Kassalapp-pris, og `THIRD_PARTY.md` nevner kilden. Det er mer enn kravet.

## 5. Kallgrenser

- Hobby: *«60 kall per minutt per konto. Grensen følger kontoen, ikke nøkkelen eller IP-adressen»* (FAQ, «Hva er rate limit …»); *«Hobby har 10 000 kall per kalendermåned per konto … nullstilles ved midnatt den 1. hver måned (norsk tid). Bedrift har ingen månedskvote.»* (FAQ)
- *«Fra 1. januar 2027 får kall over kvoten HTTP 429 med feilkoden monthly_quota_exceeded og en Retry-After-header»* (FAQ). Ved overskridelse av minuttgrensen: *«HTTP 429 med en Retry-After-header»* (FAQ).
- Bedrift: *«no configured REST API rate limit, within reasonable use»* (llms).
- Svarhodene i formprøven: `X-RateLimit-Limit: 60`, `X-Quota-Limit: 10000`, `X-Quota-Reset: 2027-01-01T00:00:00+01:00` (svar).

**For oss:** innsamleren gjør ett søk per katalogvare i mappingfilen (30) per runde, én runde i døgnet, minst 1 s mellom kall og et eget kallbudsjett (`PRICE_MAX_CALLS_PER_DAY`, standard 60). Det er omtrent 900 kall i måneden, under en tidel av Hobby-kvoten. Ved `429` eller `403` stopper runden (ingen ny prøving før neste intervall).

## 6. Hva prisene er, og hvordan de kan vises

- *«Prices are collected daily … They are chain prices, not prices or stock for individual physical stores. They are not guaranteed to match every shop's checkout price. The API does not include member prices or campaign prices from offer leaflets.»* (llms)
- *«Prices are observations in NOK at chain level. Check the observation date and do not describe stale prices as current offers or infer stock at an individual shop.»* (ai)
- *«Stikkprøver viser at nettbutikkprisen vanligvis stemmer med hyllepris, men vi kan ikke garantere at den gjør det i hver enkelt butikk.»* (FAQ)
- *«Inneholder API-et tilbud, kampanjer eller medlemspriser? Nei.»* (FAQ)
- Ferskhet: *«Bruk ikke updated_at til dette. Det endres også når navn, bilde eller andre felt oppdateres. På kassal.app regnes en pris som utdatert når den ikke er kontrollert på 14 dager.»* og *«GET /api/v1/products og /products/id/{id}: datoen på første element i price_history»* (FAQ, «Hvordan ser jeg om en pris er fersk?»). *«A missing price or check date means unknown, not zero.»* (llms)
- Dekning: *«Prisene hentes daglig fra disse kjedene: Meny, Spar og Joker, Oda, Bunnpris, Europris, Engrosnett …»*; *«Rema 1000 og Coop: nei»*; *«Kiwi: delvis … typisk rundt 170 varer»*; gamle Rema-, Kiwi- og Coop-produkter *«viser den siste prisen vi registrerte, ofte fra 2024»* (FAQ).

**For oss:** å vise prisen som «ordinær pris (kjedepris)» med «Kilde: Kassalapp» og datoen er i tråd med hvordan Kassalapp beskriver dataene. Ordet «ordinær» brukes ikke av Kassalapp; nærmest er *«hyllepris (uten medlemspriser)»* om Kiwi. Vi skriver aldri «dagens pris» eller lover sluttpris (CLAUDE.md regel 2), og en pris eldre enn 14 dager før handledagen er bare «estimat» med dato (`resolvePrice`, samme grense som Kassalapp bruker).

**Avvik fra oppgaven, med grunn:** oppgaven sa observasjonsdato = `updated_at`. Kassalapp sier uttrykkelig at `updated_at` ikke skal brukes til ferskhet, og i formprøven var `updated_at` en annen dag enn nyeste prisdato i 31 av 59 rader med pris. Vi bruker derfor datoen på første element i `price_history` (nyeste kontroll, nyeste først i alle 59 rader). Det er fortsatt Kassalapps observasjonsdato, aldri vår lesetid.

## 7. Andre forhold vi må følge

- **Bilder:** *«Kassalapp eier ikke rettighetene til bildene og kan ikke gi deg bruksrett til dem.»* (FAQ). Vi lagrer og viser ingen bilder fra Kassalapp.
- **Allergener og næring:** *«skal ikke brukes til allergivarsling, medisinsk rådgivning eller andre formål der feil kan skade noen»* (FAQ). Vi lagrer og bruker dem ikke (CLAUDE.md regel 4; allergener settes av oss).
- **Legemidler:** FAQ-en beskriver regler for produkter med `is_medicine: true`. Vi lagrer bare søk på matvarer i mappingfilen, og en rad med `is_medicine: true` avvises.
- **Logging hos Kassalapp:** *«API-kall logges med endepunkt, parametere og tidspunkt … Søkeord og strekkoder inngår i loggen.»* Servere hos Hetzner i Helsinki (FAQ). Vi sender bare faste søkeord fra mappingfilen, aldri noe fra brukerne (ingen persondata, ingen postnummer).

## Ikke dokumentert (må avklares med Kassalapp, skriftlig)

1. Om en lukket pilot uten betaling, drevet av AVVR AS for eksterne familier, er innenfor Hobby, eller om den regnes som *«bruk internt i en bedrift»*.
2. Hvor lenge lagrede priser kan beholdes.
3. Om et anonymt endepunkt i appen som gir et lite, avledet utvalg priser (katalogvare, kjede, beløp, dato) er greit, eller regnes som videreformidling.
4. Bedrift-vilkårene i sin helhet (vises først ved bestilling; konfidensielle).

Eierens avgjørelse: om piloten skal bruke Kassalapp-priser før punkt 1 er avklart, og om kontoen skal oppgraderes til Bedrift. Innsamlingen er av til `KASSALAPP_FETCH=1` er satt i drift (se `docs/synk.md`, «Ordinære priser fra Kassalapp»).
