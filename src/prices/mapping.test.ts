// Kobling fra Kassalapp-oppføringer til katalogvarer (src/prices/mapping.ts, src/data/price-map.json).
// Regelen: ingen automatisk godkjenning. Ordtreff er bare forslag (kandidat); bare en strekkode en person har godkjent gir pris.
import { describe, expect, it } from 'vitest';
import { catalog } from '../data/catalog';
import priceMapJson from '../data/price-map.json';
import { rawListing, testMap } from './fixtures';
import { parseListing } from './kassalapp';
import { mappedProducts, matchListing, priceMapProblems, type PriceMap } from './mapping';

const L = (over: Record<string, unknown> = {}) => parseListing(rawListing(over))!;
const statuses = (map: PriceMap, over: Record<string, unknown> = {}) => matchListing(L(over), map, catalog).map((m) => [m.product, m.status, m.packOk]);

describe('matchListing', () => {
  it('godkjent strekkode med riktig pakning gir godkjent', () => {
    expect(statuses(testMap())).toEqual([['pasta500', 'godkjent', true]]);
  });
  it('et perfekt ordtreff uten godkjenning er bare kandidat (ingen automatisk godkjenning)', () => {
    expect(statuses(testMap({ godkjent: [] }))).toEqual([['pasta500', 'kandidat', true]]);
    expect(statuses(testMap(), { ean: '0000000000024' })).toEqual([['pasta500', 'kandidat', true]]);
  });
  it('godkjent strekkode med feil pakning går til kontroll (kandidat), ikke til pris', () => {
    expect(statuses(testMap(), { weight: 1, weight_unit: 'kg' })).toEqual([['pasta500', 'kandidat', false]]);
    expect(statuses(testMap(), { weight: null, weight_unit: null, name: 'SYNTETISK Spagetti' })).toEqual([['pasta500', 'kandidat', false]]);
  });
  it('toleranse bare når mappingfilen sier det', () => {
    const map = testMap({ entries: [{ product: 'pasta500', search: 'spagetti', require: ['spagetti'], forbid: [], tolerancePct: 5 }] });
    expect(statuses(map, { weight: 510, weight_unit: 'g' })).toEqual([['pasta500', 'godkjent', true]]);
    expect(statuses(map, { weight: 530, weight_unit: 'g' })).toEqual([['pasta500', 'kandidat', false]]);
  });
  it('avvisning vinner alltid, også over godkjenning', () => {
    const map = testMap({ avvist: [{ ean: '0000000000017' }] });
    expect(statuses(map)).toEqual([['pasta500', 'avvist', true]]);
    const onlyLink = testMap({ avvist: [{ ean: '0000000000017', product: 'kd400' }] });
    expect(statuses(onlyLink)).toEqual([['pasta500', 'godkjent', true]]);
  });
  it('forbudte ord og manglende ord gir ingen kobling', () => {
    expect(statuses(testMap({ godkjent: [] }), { name: 'SYNTETISK Fullkorn spagetti 500g' })).toEqual([]);
    expect(statuses(testMap({ godkjent: [] }), { name: 'SYNTETISK Makaroni 500g' })).toEqual([]);
  });
  it('ord må stå som hele ord: sammensatte ord treffer ikke («spagettisaus» er ikke spagetti)', () => {
    expect(statuses(testMap({ godkjent: [] }), { name: 'SYNTETISK Svinekjøttdeig 400g', weight: 400 })).toEqual([]);
    expect(statuses(testMap({ godkjent: [] }), { name: 'SYNTETISK Spagettisaus 500g' })).toEqual([]);
    expect(statuses(testMap({ godkjent: [] }), { name: 'SYNTETISK Kjøttdeig storfe 400g', weight: 400 })).toEqual([['kd400', 'kandidat', true]]);
  });
  it('alternativer med | i et påkrevd ord (f.eks. entall og flertall)', () => {
    const map = testMap({ godkjent: [], entries: [{ product: 'gul1000', search: 'gulrot', require: ['gulrot|gulrøtter'], forbid: [] }] });
    expect(statuses(map, { name: 'SYNTETISK Gulrøtter 1kg', weight: 1, weight_unit: 'kg' })).toEqual([['gul1000', 'kandidat', true]]);
    expect(statuses(map, { name: 'SYNTETISK Gulrot 1kg', weight: 1, weight_unit: 'kg' })).toEqual([['gul1000', 'kandidat', true]]);
  });
  it('uten vekt fra Kassalapp leses pakningen av navnet; flerpakninger og uklare navn gir ukjent pakning', () => {
    expect(statuses(testMap(), { weight: null, weight_unit: null, name: 'SYNTETISK Spagetti 500 g' })).toEqual([['pasta500', 'godkjent', true]]);
    expect(statuses(testMap(), { weight: null, weight_unit: null, name: 'SYNTETISK Spagetti 0,5kg' })).toEqual([['pasta500', 'godkjent', true]]);
    expect(statuses(testMap(), { weight: null, weight_unit: null, name: 'SYNTETISK Spagetti 4x125g' })).toEqual([['pasta500', 'kandidat', false]]);
    expect(statuses(testMap(), { weight: null, weight_unit: null, name: 'SYNTETISK Spagetti 500g/1kg' })).toEqual([['pasta500', 'kandidat', false]]);
    // Vekten fra Kassalapp går foran navnet.
    expect(statuses(testMap(), { weight: 1, weight_unit: 'kg', name: 'SYNTETISK Spagetti 500g' })).toEqual([['pasta500', 'kandidat', false]]);
  });
  it('legemidler og oppføringer uten strekkode blir aldri godkjent', () => {
    expect(statuses(testMap(), { is_medicine: true })).toEqual([]);
    expect(statuses(testMap(), { ean: null })).toEqual([['pasta500', 'kandidat', true]]);
  });
});

describe('src/data/price-map.json', () => {
  const map = priceMapJson as PriceMap;
  it('er gyldig mot katalogen (kjente produkter, ett oppslag per produkt, gyldige strekkoder)', () => {
    expect(priceMapProblems(map, catalog)).toEqual([]);
  });
  it('dekker ca. 30 katalogvarer som oppskriftene bruker', () => {
    const used = new Set(catalog.recipes.flatMap((r) => r.lines.map((l) => l.ingredient)));
    const products = mappedProducts(map);
    expect(products.length).toBeGreaterThanOrEqual(28);
    for (const p of products) expect(used.has(catalog.products.find((x) => x.id === p)!.ingredient)).toBe(true);
  });
  it('ingen godkjenning er satt av KI: hver godkjenning har en rolle og dato, og «KI» står aldri som godkjenner', () => {
    for (const g of map.godkjent) {
      expect(g.by).toBeTruthy();
      expect(g.by).not.toMatch(/\bKI\b|claude|ai-|automatisk/i);
      expect(g.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
  it('validering fanger feil: ukjent produkt, dobbel oppføring, ugyldig strekkode, godkjenning uten rolle', () => {
    const bad = testMap({
      entries: [...testMap().entries, { product: 'finnesikke', search: 'x', require: ['x'], forbid: [] }, { product: 'pasta500', search: 'y', require: ['y'], forbid: [] }],
      godkjent: [{ ean: 'abc', product: 'pasta500', by: '', date: '2026-12-15' }, { ean: '0000000000031', product: 'pasta500', by: 'KI-utkast (Claude)', date: '2026-12-15' }],
    });
    const problems = priceMapProblems(bad, catalog).join('\n');
    expect(problems).toMatch(/finnesikke/);
    expect(problems).toMatch(/pasta500.*flere/);
    expect(problems).toMatch(/strekkode/);
    expect(problems).toMatch(/rolle/);
    expect(problems).toMatch(/KI/);
  });
});
