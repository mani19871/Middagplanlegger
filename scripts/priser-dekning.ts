// Dekningsrapport for ordinære priser fra Kassalapp: per kjede hvor mange katalogvarer i src/data/price-map.json har fersk
// godkjent pris, bare estimat eller mangler, og hvor mange forslag som venter kontroll. Bare tellinger, aldri priser,
// produktnavn eller strekkoder (lim gjerne utskriften inn i phase0/). Leser prislageret, skriver ingenting.
//   PRICE_DB=data/priser.sqlite npm run priser:dekning -- --dato 2026-12-15
//   npm run priser:dekning -- --kontroll   (forslag til redaktøren: navn, strekkode, pakning og prisalder; bare i terminalen,
//                                          ikke lim inn i repoet; se docs/synk.md, «Ordinære priser fra Kassalapp»)
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { catalog } from '../src/data/catalog';
import priceMapJson from '../src/data/price-map.json';
import { osloDate } from '../src/engine/oslo';
import { priceAgeDays } from '../src/engine/prices';
import { priceCoverage, type CoverageRow } from '../src/prices/coverage';
import { mappedProducts, matchListing, priceMapProblems, type PriceMap } from '../src/prices/mapping';
import { SqlitePriceStore } from '../server/prices/sqlite';

const args = process.argv.slice(2);
const arg = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const date = arg('--dato') ?? osloDate(new Date().toISOString())!;
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { console.error('Bruk --dato ÅÅÅÅ-MM-DD.'); process.exit(1); }
const db = process.env.PRICE_DB ?? join(process.env.DATA_DIR ?? join(process.cwd(), 'data'), 'priser.sqlite');
if (!existsSync(db)) { console.error(`Fant ikke prislageret (${db}). Sett PRICE_DB.`); process.exit(1); }
const map = priceMapJson as PriceMap;
const problems = priceMapProblems(map, catalog);
if (problems.length) { console.error(`Mappingfilen har feil:\n- ${problems.join('\n- ')}`); process.exit(1); }

const store = new SqlitePriceStore(db);
const rows = await store.all(Number.MAX_SAFE_INTEGER);
const last = await store.lastFetch();
const mapped = mappedProducts(map);
const cov: CoverageRow[] = [];
const review = new Map<string, string[]>();
for (const r of rows) {
  const l = { id: r.id, ean: r.ean, code: r.code, name: r.name, priceOre: r.priceOre, observed: r.observed, amount: r.amount, unit: r.unit, medicine: false };
  for (const m of matchListing(l, map, catalog)) {
    cov.push({ product: m.product, chain: r.chain, observed: r.observed, status: m.status, packOk: m.packOk });
    if (args.includes('--kontroll') && m.status === 'kandidat') {
      const age = priceAgeDays(r.observed, date);
      const line = `  ${r.chain.padEnd(9)} ${r.ean ?? 'uten strekkode'}  ${r.name}  [${r.amount ?? '?'} ${r.unit ?? ''}${m.packOk ? '' : ', feil pakning'}]  ${age === null ? '?' : `${age} d`}`;
      review.set(m.product, [...(review.get(m.product) ?? []), line]);
    }
  }
}
const c = priceCoverage(cov, mapped, date);
console.log(`Prisdekning (Kassalapp) ${date}: ${mapped.length} katalogvarer i mappingfilen, ${map.godkjent.length} godkjente strekkoder. Siste henting: ${last ?? 'aldri'}.`);
console.log('Fersk = godkjent pris høyst 14 dager før datoen. Forslag er ikke godkjent og gir aldri pris i appen.\n');
console.log('| Kjede | Fersk | Estimat | Mangler | Forslag, fersk | Forslag, gammel | Bare feil pakning |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
for (const x of c) console.log(`| ${x.label} | ${x.fresh} | ${x.estimat} | ${x.mangler} | ${x.kandidatFersk} | ${x.kandidatGammel} | ${x.kunFeilPakning} |`);
if (args.includes('--kontroll')) {
  console.log('\nForslag til kontroll (bare i terminalen; godkjenn i src/data/price-map.json under "godkjent" med rolle og dato):');
  for (const p of mapped) {
    const list = review.get(p);
    if (!list) continue;
    console.log(`\n${p} (${catalog.products.find((x) => x.id === p)!.name}):`);
    for (const l of list.sort()) console.log(l);
  }
}
await store.close();
