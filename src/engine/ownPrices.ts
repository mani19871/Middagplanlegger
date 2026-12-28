// Egne priser: ordinær hyllepris husstanden selv har sett og skrevet inn. Ren og deterministisk: dato settes utenfor.
// Lagres i innstillingsdokumentet og flettes per produkt og butikk (sync/docs.ts). Ingen fritekst og ingen persondata.
import type { Catalog, OwnPrice, PriceObs } from './types';
import { civilDay, osloDate } from './oslo';
import { obsValidOn } from './prices';

/** Kilden som vises sammen med prisen (regel 2). */
export const OWN_PRICE_SOURCE = 'Egen pris, skrevet inn i husstanden';
/** Høyeste beløp er 10 000 kr per pakke: fanger tastefeil uten å stoppe ekte varer. */
export const OWN_PRICE_LIMITS = { count: 150, ore: 1_000_000 };

const PRODUCT = /^[a-z0-9][a-z0-9_-]{0,39}$/i;
const STORE = /^[a-z0-9][a-z0-9:_-]{0,39}$/i;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const ownPriceKey = (p: Pick<OwnPrice, 'product' | 'store'>) => `${p.product}|${p.store}`;
const byKey = (a: OwnPrice, b: OwnPrice) => (ownPriceKey(a) < ownPriceKey(b) ? -1 : ownPriceKey(a) > ownPriceKey(b) ? 1 : 0);

/** Fast rekkefølge, og ingen tom liste, slik dokumentet lagrer dem. */
export const normalizeOwnPrices = (prices: OwnPrice[] | undefined): OwnPrice[] | undefined =>
  prices && prices.length > 0 ? [...prices].sort(byKey) : undefined;

/** Kroner fra et tekstfelt («32,90», «32.9», «32 kr») til øre. Ugyldig beløp gir null, aldri en gjettet pris. */
export function parseOwnPrice(raw: string): number | null {
  const m = /^(\d{1,3}(?:\s\d{3})+|\d{1,6})(?:[.,](\d{1,2}))?(?:\s*kr\.?)?$/i.exec(raw.trim());
  if (!m) return null;
  const ore = Number(m[1].replace(/\s/g, '')) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return ore > 0 && ore <= OWN_PRICE_LIMITS.ore ? ore : null;
}

/** Setter prisen for produktet i butikken. En eldre egen pris for det samme erstattes. */
export const setOwnPrice = (prices: OwnPrice[] | undefined, p: OwnPrice): OwnPrice[] | undefined =>
  normalizeOwnPrices([...(prices ?? []).filter((x) => ownPriceKey(x) !== ownPriceKey(p)), p]);
export const removeOwnPrice = (prices: OwnPrice[] | undefined, key: string): OwnPrice[] | undefined =>
  normalizeOwnPrices((prices ?? []).filter((x) => ownPriceKey(x) !== key));

/**
 * Streng validering (server og klient). Id-ene sjekkes på form, ikke mot katalogen: et produkt som senere tas ut av
 * katalogen, skal ikke gjøre hele innstillingsdokumentet ugyldig og stoppe synken. Ukjente id-er brukes aldri i kurven.
 */
export function isValidOwnPrices(v: unknown): boolean {
  if (v === undefined) return true;
  if (!Array.isArray(v) || v.length > OWN_PRICE_LIMITS.count) return false;
  const seen = new Set<string>();
  for (const p of v) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
    if (!Object.keys(p).every((k) => k === 'product' || k === 'store' || k === 'ore' || k === 'observed')) return false;
    const { product, store, ore, observed } = p as Record<string, unknown>;
    if (typeof product !== 'string' || !PRODUCT.test(product) || typeof store !== 'string' || !STORE.test(store)) return false;
    if (typeof ore !== 'number' || !Number.isInteger(ore) || ore <= 0 || ore > OWN_PRICE_LIMITS.ore) return false;
    const d = typeof observed === 'string' ? DATE.exec(observed) : null;
    if (!d || civilDay(Number(d[1]), Number(d[2]), Number(d[3])) === null) return false;
    const key = ownPriceKey({ product, store });
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/**
 * Legger egne priser inn i katalogen som `ordinær` med egen kilde og dato. For samme produkt og butikk gjelder nyeste
 * observasjon: den egne prisen erstatter andre priser som ikke er nyere, også når den er høyere (`resolvePrice` ville
 * ellers valgt den laveste), og viker for en nyere pris som gjelder på handledagen. Aldersregelen (14 dager) er uendret.
 * Priser for ukjente produkter eller butikker, og priser datert etter handledagen, brukes ikke.
 */
export function withOwnPrices(base: Catalog, own: OwnPrice[] | undefined, shopDate: string): Catalog {
  if (!own || own.length === 0) return base;
  const products = new Set(base.products.map((p) => p.id)), stores = new Set(base.stores.map((s) => s.id));
  const usable = new Map(own.filter((p) => products.has(p.product) && stores.has(p.store) && p.observed <= shopDate).map((p) => [ownPriceKey(p), p]));
  const keyOf = (o: PriceObs) => ownPriceKey({ product: o.productId, store: o.storeId });
  for (const o of base.prices) {
    const mine = usable.get(keyOf(o));
    if (mine && (osloDate(o.observed) ?? '') > mine.observed && obsValidOn(o, shopDate)) usable.delete(keyOf(o));
  }
  if (usable.size === 0) return base;
  const added: PriceObs[] = [...usable.values()].sort(byKey).map((p) => ({
    productId: p.product, storeId: p.store, ore: p.ore, status: 'ordinær', source: OWN_PRICE_SOURCE, observed: p.observed,
  }));
  return { ...base, prices: [...base.prices.filter((o) => !usable.has(keyOf(o))), ...added] };
}
