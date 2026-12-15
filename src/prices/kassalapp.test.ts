// Normalisering av Kassalapp-svar (src/prices/kassalapp.ts). Bare SYNTETISKE data (fixtures.ts).
import { describe, expect, it } from 'vitest';
import { rawListing, rawSearch } from './fixtures';
import { chainFromCode, KASSALAPP_CHAINS, parseListing, parseSearch, sizeFromName } from './kassalapp';

describe('parseListing', () => {
  it('pris og observasjonsdato kommer fra nyeste prisregistrering (price_history[0]), aldri fra updated_at', () => {
    const l = parseListing(rawListing())!;
    expect(l).toEqual({ id: '900001', ean: '0000000000017', code: 'MENY_NO', name: 'SYNTETISK Spagetti 500g', priceOre: 2190, observed: '2026-12-14', amount: 500, unit: 'g', medicine: false });
    // updated_at er 2026-12-15; prisen ble sist kontrollert 2026-12-14.
    expect(l.observed).not.toBe('2026-12-15');
  });
  it('observasjonsdatoen er norsk dato: en kontroll like før midnatt UTC er neste dag i Norge', () => {
    expect(parseListing(rawListing({ price_history: [{ price: 10, date: '2026-12-14T23:30:00.000000Z' }] }))!.observed).toBe('2026-12-15');
  });
  it('uten prisregistrering er pris og dato ukjent (aldri null kroner, aldri current_price uten dato)', () => {
    const l = parseListing(rawListing({ price_history: [] }))!;
    expect([l.priceOre, l.observed]).toEqual([null, null]);
    expect(parseListing(rawListing({ price_history: [{ price: 0, date: '2026-12-14T07:00:00Z' }] }))!.priceOre).toBeNull();
    expect(parseListing(rawListing({ price_history: [{ price: 12, date: 'ikke en dato' }] }))!.observed).toBeNull();
  });
  it('enheter: kg og l regnes om til g og ml; ukjente enheter gir ukjent mengde', () => {
    expect(parseListing(rawListing({ weight: 1.5, weight_unit: 'kg' }))!).toMatchObject({ amount: 1500, unit: 'g' });
    expect(parseListing(rawListing({ weight: 1, weight_unit: 'l' }))!).toMatchObject({ amount: 1000, unit: 'ml' });
    expect(parseListing(rawListing({ weight: 3, weight_unit: 'dl' }))!).toMatchObject({ amount: 300, unit: 'ml' });
    expect(parseListing(rawListing({ weight: 12, weight_unit: 'stk' }))!).toMatchObject({ amount: 12, unit: 'stk' });
    expect(parseListing(rawListing({ weight: 2, weight_unit: 'pakke' }))!).toMatchObject({ amount: null, unit: null });
    expect(parseListing(rawListing({ weight: -1, weight_unit: 'g' }))!).toMatchObject({ amount: null, unit: null });
  });
  it('legemidler merkes, så de aldri lagres', () => {
    expect(parseListing(rawListing({ is_medicine: true }))!.medicine).toBe(true);
  });
  it('rader uten id eller kjede (leverandørdata, store: null) og rare typer avvises', () => {
    expect(parseListing(rawListing({ store: null }))).toBeNull();
    expect(parseListing(rawListing({ id: null }))).toBeNull();
    expect(parseListing('tull')).toBeNull();
    expect(parseListing(rawListing({ ean: 12345 }))!.ean).toBeNull();
    expect(parseListing(rawListing({ ean: '12ab' }))!.ean).toBeNull();
  });
});

describe('parseSearch', () => {
  it('gir oppføringene og om det finnes flere sider', () => {
    const r = parseSearch(rawSearch([rawListing(), rawListing({ id: 900002, store: null })], 'https://example.test/2'));
    expect(r.listings.map((l) => l.id)).toEqual(['900001']);
    expect(r.more).toBe(true);
    expect(parseSearch(rawSearch([])).more).toBe(false);
    expect(parseSearch({ data: 'ikke en liste' })).toEqual({ listings: [], more: false });
  });
});

describe('kjeder', () => {
  it('kjente kjedekoder gir normalisert kjedenavn; ukjente gir null', () => {
    expect(chainFromCode('MENY_NO')).toMatchObject({ chain: 'MENY' });
    expect(chainFromCode('REMA_1000')).toMatchObject({ chain: 'REMA 1000' });
    expect(chainFromCode('ENGROSSNETT_NO')).toBeNull();
    expect(new Set(KASSALAPP_CHAINS.map((c) => c.chain)).size).toBe(KASSALAPP_CHAINS.length);
  });
});

describe('sizeFromName', () => {
  it('leser én størrelse med enhet fra navnet', () => {
    expect(sizeFromName('SYNTETISK Lettmelk 0.5% 1.75L')).toEqual({ amount: 1750, unit: 'ml' });
    expect(sizeFromName('SYNTETISK Lettmelk 1 Liter')).toEqual({ amount: 1000, unit: 'ml' });
    expect(sizeFromName('SYNTETISK Rømme 3 dl')).toEqual({ amount: 300, unit: 'ml' });
    expect(sizeFromName('SYNTETISK Ost 400g')).toEqual({ amount: 400, unit: 'g' });
    expect(sizeFromName('SYNTETISK Poteter 1,5 kg')).toEqual({ amount: 1500, unit: 'g' });
    expect(sizeFromName('SYNTETISK Egg 12stk')).toEqual({ amount: 12, unit: 'stk' });
  });
  it('flerpakninger, flere størrelser og navn uten størrelse gir null (går til kontroll)', () => {
    expect(sizeFromName('SYNTETISK Saus 4x53g')).toBeNull();
    expect(sizeFromName('SYNTETISK Saus 4 x 53 g')).toBeNull();
    expect(sizeFromName('SYNTETISK Ost 400g/800g')).toBeNull();
    expect(sizeFromName('SYNTETISK Lettmelk 0.5%')).toBeNull();
    expect(sizeFromName('SYNTETISK Kokosmelk 17-19% fett')).toBeNull();
  });
});
