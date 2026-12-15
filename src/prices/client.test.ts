// Kjedepriser fra Kassalapp i appen (src/prices/client.ts): prisobservasjoner med status ordinær, kilde og dato, og
// kjeder som kan velges bare når de har ferske priser. Planmotoren er uendret: samme kurv med og uten Kassalapp-svar for
// butikkene som er valgt, aldersregelen gjelder (estimat med dato), og ukjent pris vinner aldri. Bare SYNTETISKE priser.
import { describe, expect, it } from 'vitest';
import { catalog } from '../data/catalog';
import { defaultSettings } from '../data/defaults';
import { alternatives, buildBasket, generatePlan, type Ctx } from '../engine/planner';
import { resolvePrice } from '../engine/prices';
import type { Settings } from '../engine/types';
import { kassalappStoreId, kassalappStoreName, MIN_FRESH_SHARE, withKassalapp, type PriceApiResponse } from './client';

const SHOP = '2026-12-16';
const MAPPED = ['pasta500', 'tomat400', 'kd400', 'lok3'];
const resp = (over: Partial<PriceApiResponse> = {}): PriceApiResponse => ({
  status: 'ok', error: null, source: 'kassalapp', credit: 'Kassalapp (kassal.app)', observed: '2026-12-15T08:00:00.000Z', mapped: MAPPED, truncated: false,
  prices: [
    // MENY: alle fire ferske (SYNTETISKE beløp).
    { product: 'pasta500', chain: 'MENY', ore: 2100, observed: '2026-12-15' }, { product: 'tomat400', chain: 'MENY', ore: 1300, observed: '2026-12-15' },
    { product: 'kd400', chain: 'MENY', ore: 5200, observed: '2026-12-14' }, { product: 'lok3', chain: 'MENY', ore: 2400, observed: '2026-12-15' },
    // REMA 1000: bare gamle priser (estimat), skal ikke kunne velges.
    { product: 'pasta500', chain: 'REMA 1000', ore: 1500, observed: '2024-05-05' }, { product: 'kd400', chain: 'REMA 1000', ore: 3900, observed: '2024-05-05' },
    // SPAR: én av fire fersk (under halvparten), skal ikke kunne velges.
    { product: 'pasta500', chain: 'SPAR', ore: 2000, observed: '2026-12-15' },
  ],
  ...over,
});

describe('withKassalapp', () => {
  it('uten svar, med feil eller uten priser er katalogen nøyaktig den samme (samme objekt)', () => {
    expect(withKassalapp(catalog, null, SHOP).catalog).toBe(catalog);
    expect(withKassalapp(catalog, resp({ status: 'error', prices: [] }), SHOP).catalog).toBe(catalog);
    expect(withKassalapp(catalog, resp({ status: 'av', prices: [] }), SHOP).catalog).toBe(catalog);
    expect(withKassalapp(catalog, resp({ prices: [] }), SHOP).catalog).toBe(catalog);
  });
  it('legger til kjeden som butikk (kjedenivå) og prisene som ordinær med kilde Kassalapp og Kassalapps dato', () => {
    const { catalog: c } = withKassalapp(catalog, resp(), SHOP);
    expect(c.stores.slice(0, catalog.stores.length)).toEqual(catalog.stores); // demobutikkene står uendret
    const meny = c.stores.find((s) => s.id === kassalappStoreId('MENY'))!;
    expect(meny).toEqual({ id: 'kassalapp:MENY', name: 'Meny (kjedepris fra Kassalapp)', scope: 'kjede' });
    const obs = c.prices.filter((p) => p.storeId === meny.id);
    expect(obs).toHaveLength(4);
    expect(obs.find((p) => p.productId === 'kd400')).toEqual({ productId: 'kd400', storeId: 'kassalapp:MENY', ore: 5200, status: 'ordinær', source: 'Kassalapp (kassal.app)', observed: '2026-12-14' });
    // Demoprisene er med uendret og fortsatt merket som demodata.
    expect(c.prices.filter((p) => p.source === 'Demodata')).toEqual(catalog.prices);
  });
  it('bare kjeder der minst halvparten av katalogvarene har fersk pris kan velges; Rema 1000 (bare gamle) og SPAR (én av fire) kan ikke', () => {
    const r = withKassalapp(catalog, resp(), SHOP);
    expect(MIN_FRESH_SHARE).toBe(0.5);
    expect(r.catalog.stores.map((s) => s.id).filter((id) => id.startsWith('kassalapp:'))).toEqual(['kassalapp:MENY']);
    expect(r.chains.map((c) => [c.chain, c.fresh, c.estimat, c.mangler, c.selectable])).toEqual(expect.arrayContaining([
      ['MENY', 4, 0, 0, true], ['REMA 1000', 0, 2, 2, false], ['SPAR', 1, 0, 3, false], ['KIWI', 0, 0, 4, false],
    ]));
    // Prisene til kjeder som ikke kan velges, kommer ikke inn i katalogen.
    expect(r.catalog.prices.some((p) => p.storeId === 'kassalapp:REMA 1000' || p.storeId === 'kassalapp:SPAR')).toBe(false);
  });
  it('kjedene vurderes mot handledagen: tre uker senere er Meny-prisene gamle, og kjeden kan ikke lenger velges', () => {
    const r = withKassalapp(catalog, resp(), '2027-01-06');
    expect(r.chains.find((c) => c.chain === 'MENY')).toMatchObject({ fresh: 0, estimat: 4, selectable: false });
    expect(r.catalog).toBe(catalog);
  });
  it('ugyldige rader i svaret brukes ikke (ukjent produkt eller kjede, beløp, dato)', () => {
    const r = withKassalapp(catalog, resp({ prices: [
      ...resp().prices.slice(0, 4),
      { product: 'finnesikke', chain: 'MENY', ore: 100, observed: '2026-12-15' }, { product: 'pasta500', chain: 'ENGROS', ore: 100, observed: '2026-12-15' },
      { product: 'pasta500', chain: 'MENY', ore: 0, observed: '2026-12-15' }, { product: 'pasta500', chain: 'MENY', ore: 12.5, observed: '2026-12-15' },
      { product: 'pasta500', chain: 'MENY', ore: 100, observed: 'i går' },
    ] }), SHOP);
    expect(r.catalog.prices.filter((p) => p.storeId === 'kassalapp:MENY')).toHaveLength(4);
  });
  it('butikknavn for lagrede valg kan leses av id-en også når Kassalapp ikke svarer', () => {
    expect(kassalappStoreName('kassalapp:MENY')).toBe('Meny (kjedepris fra Kassalapp)');
    expect(kassalappStoreName('kassalapp:UKJENT')).toBeNull();
    expect(kassalappStoreName('demoA')).toBeNull();
  });
});

describe('planmotoren med og uten Kassalapp-priser', () => {
  const settings: Settings = { ...defaultSettings };
  const ctxFor = (c = catalog, shopDate = SHOP, s: Settings = settings): Ctx => ({ catalog: c, settings: s, shopDate });
  it('samme plan, kurv og sammenligning for demobutikkene med og uten Kassalapp-svar (planmotoren er uendret)', () => {
    const withK = withKassalapp(catalog, resp(), SHOP).catalog;
    const plain = generatePlan(ctxFor());
    expect(generatePlan(ctxFor(withK))).toEqual(plain);
    expect(buildBasket(plain, settings.storeIds, ctxFor(withK))).toEqual(buildBasket(plain, settings.storeIds, ctxFor()));
    expect(alternatives(plain, ctxFor(withK))).toEqual(alternatives(plain, ctxFor()));
  });
  it('en fersk Kassalapp-pris er ordinær med dato; samme pris etter 15 dager er estimat (aldersregelen, uendret)', () => {
    const withK = withKassalapp(catalog, resp(), SHOP).catalog;
    expect(resolvePrice('pasta500', 'kassalapp:MENY', { catalog: withK, shopDate: SHOP })).toEqual({
      obs: { productId: 'pasta500', storeId: 'kassalapp:MENY', ore: 2100, status: 'ordinær', source: 'Kassalapp (kassal.app)', observed: '2026-12-15' }, stale: false,
    });
    expect(resolvePrice('pasta500', 'kassalapp:MENY', { catalog: withK, shopDate: '2026-12-31' })).toMatchObject({ obs: { status: 'estimat', observed: '2026-12-15' }, stale: true });
  });
  it('en kjede med manglende pris vinner aldri sammenligningen (ufullstendig prisgrunnlag)', () => {
    const withK = withKassalapp(catalog, resp(), SHOP).catalog;
    const s: Settings = { ...settings, regularStoreId: 'demoB', storeIds: ['demoB', 'kassalapp:MENY'], maxStops: 2 };
    const slots = generatePlan(ctxFor(withK, SHOP, s));
    const a = alternatives(slots, ctxFor(withK, SHOP, s));
    // Meny har bare fire varer; en kurv med bare Meny er ufullstendig, og kombinasjonen må være komplett for å vinne.
    expect(buildBasket(slots, ['kassalapp:MENY'], ctxFor(withK, SHOP, s)).complete).toBe(false);
    if (a.combo) expect(a.combo.complete).toBe(true);
    if (a.recommended === 'combo') expect(a.combo!.complete).toBe(true);
  });
  it('valgt Kassalapp-kjede uten svar gir ukjent pris, aldri demopris i kjedens navn', () => {
    const s: Settings = { ...settings, regularStoreId: 'kassalapp:MENY', storeIds: ['kassalapp:MENY'] };
    const slots = generatePlan(ctxFor(catalog, SHOP, s));
    const b = buildBasket(slots, ['kassalapp:MENY'], ctxFor(catalog, SHOP, s));
    expect(b.complete).toBe(false);
    expect(b.lines.every((l) => l.status === 'ukjent' && l.source === null)).toBe(true);
  });
});
