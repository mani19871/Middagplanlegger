import { describe, expect, it } from 'vitest';
import { miniCatalog } from '../acceptance/util';
import { isValidOwnPrices, normalizeOwnPrices, OWN_PRICE_LIMITS, OWN_PRICE_SOURCE, parseOwnPrice, removeOwnPrice, setOwnPrice, withOwnPrices } from './ownPrices';
import type { OwnPrice } from './types';

const DAY = '2026-11-23';
const own = (over: Partial<OwnPrice> = {}): OwnPrice => ({ product: 'pa', store: 'S1', ore: 4990, observed: '2026-11-22', ...over });

describe('parseOwnPrice', () => {
  it('leser norske beløp til øre', () => {
    for (const [raw, ore] of [['32,90', 3290], ['32.9', 3290], [' 32 kr ', 3200], ['0,50', 50], ['1 299', 129900], ['10000', 1_000_000]] as const) expect(parseOwnPrice(raw), raw).toBe(ore);
  });
  it('avviser tomt, null, negativt, tekst, for mange desimaler og for høyt beløp', () => {
    for (const raw of ['', '0', '0,00', '-5', 'tretti', '32,905', '1e3', '10000,01', '12 34', '3290 øre']) expect(parseOwnPrice(raw), raw).toBeNull();
  });
});

describe('setOwnPrice / removeOwnPrice', () => {
  it('én pris per produkt og butikk, fast rekkefølge, og tom liste blir undefined', () => {
    const two = setOwnPrice(setOwnPrice(undefined, own({ product: 'pb' })), own());
    expect(two!.map((p) => p.product)).toEqual(['pa', 'pb']);
    expect(setOwnPrice(two, own({ ore: 100 }))).toEqual([own({ ore: 100 }), own({ product: 'pb' })]);
    expect(removeOwnPrice([own()], 'pa|S1')).toBeUndefined();
    expect(normalizeOwnPrices([])).toBeUndefined();
  });
});

describe('isValidOwnPrices', () => {
  it('godtar gyldige priser, også for et produkt som ikke lenger er i katalogen', () => {
    expect(isValidOwnPrices(undefined)).toBe(true);
    expect(isValidOwnPrices([own(), own({ store: 'kassalapp:MENY_NO' }), own({ product: 'utgatt-vare' })])).toBe(true);
  });
  it('avviser ukjente felt, dubletter, ugyldig beløp, dato og id, og for mange', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => own({ product: `p${i}` }));
    expect(isValidOwnPrices(many(OWN_PRICE_LIMITS.count))).toBe(true);
    for (const bad of [
      'x', [null], [{ ...own(), by: 'Ola' }], [own(), own({ ore: 1 })], [own({ ore: 0 })], [own({ ore: 1.5 })], [own({ ore: OWN_PRICE_LIMITS.ore + 1 })],
      [own({ observed: '2026-02-30' })], [own({ observed: '2026-11-22T10:00:00Z' })], [own({ product: 'Melk til Ola' })], [own({ store: '' })], many(OWN_PRICE_LIMITS.count + 1),
    ]) expect(isValidOwnPrices(bad), JSON.stringify(bad).slice(0, 80)).toBe(false);
  });
});

describe('withOwnPrices', () => {
  const base = miniCatalog({ prices: [['pa', 'S1', 3000], ['pa', 'S2', 3500], ['pb', 'S1', 2000]] }); // observert 2026-11-20
  const at = (c: typeof base, product: string, store: string) => c.prices.filter((p) => p.productId === product && p.storeId === store);

  it('uten egne priser er katalogen nøyaktig den samme', () => {
    expect(withOwnPrices(base, undefined, DAY)).toBe(base);
    expect(withOwnPrices(base, [], DAY)).toBe(base);
  });
  it('erstatter prisen for samme produkt og butikk, også når den egne er høyere, og rører ikke resten', () => {
    const c = withOwnPrices(base, [own()], DAY);
    expect(at(c, 'pa', 'S1')).toEqual([{ productId: 'pa', storeId: 'S1', ore: 4990, status: 'ordinær', source: OWN_PRICE_SOURCE, observed: '2026-11-22' }]);
    expect(at(c, 'pa', 'S2')).toEqual(at(base, 'pa', 'S2'));
    expect(base.prices).toHaveLength(3);
  });
  it('viker for en nyere pris, men ikke for et nyere tilbud som er utløpt på handledagen', () => {
    expect(withOwnPrices(base, [own({ observed: '2026-11-19' })], DAY)).toBe(base);
    const expired = miniCatalog({ prices: [['pa', 'S1', 1000, 'tilbud', '2026-11-21']] });
    expect(at(withOwnPrices(expired, [own({ observed: '2026-11-19' })], DAY), 'pa', 'S1')).toMatchObject([{ ore: 4990 }]);
  });
  it('bruker ikke ukjent produkt, ukjent butikk eller en pris datert etter handledagen', () => {
    expect(withOwnPrices(base, [own({ product: 'px' }), own({ store: 'S9' }), own({ observed: '2026-11-24' })], DAY)).toBe(base);
  });
});
