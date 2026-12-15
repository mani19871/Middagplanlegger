// Ordinære kjedepriser fra Kassalapp i appen (GET /api/priser, server/prices/api.ts). Prisene blir prisobservasjoner med
// status `ordinær`, kilde «Kassalapp (kassal.app)» og Kassalapps dato; planmotoren behandler dem som alle andre priser
// (aldersregel i resolvePrice: eldre enn 14 dager før handledagen = estimat med dato; ukjent pris vinner aldri).
// Bare kjeder der minst halvparten av katalogvarene i mappingfilen har fersk pris på handledagen, kan velges som butikk.
// Svaret lagres og synkes aldri (som tilbud fra Tjek); valgt butikk-id i innstillingene er bare en id.
import type { Catalog, PriceObs, Store } from '../engine/types';
import { priceCoverage, type ChainCoverage } from './coverage';
import { chainInfo, KASSALAPP_CREDIT } from './kassalapp';

export interface PriceApiEntry { product: string; chain: string; ore: number; observed: string }
export interface PriceApiResponse {
  status: 'ok' | 'loading' | 'error' | 'av'; error: string | null; source: 'kassalapp'; credit: string;
  /** Når serveren sist hentet fra Kassalapp (ikke når prisene ble observert; det står per pris). */
  observed: string | null;
  /** Katalogvarene mappingfilen dekker (grunnlaget for dekning per kjede). */
  mapped: string[];
  /** Bare godkjente koblinger: katalogvare, kjede, pris i øre og Kassalapps observasjonsdato. */
  prices: PriceApiEntry[];
  truncated: boolean;
}

export const KASSALAPP_STORE_PREFIX = 'kassalapp:';
export const kassalappStoreId = (chain: string) => `${KASSALAPP_STORE_PREFIX}${chain}`;
const storeName = (label: string) => `${label} (kjedepris fra Kassalapp)`;
/** Navnet på en Kassalapp-butikk ut fra id-en alene (lagrede valg når svaret mangler), ellers null. */
export function kassalappStoreName(id: string | null | undefined): string | null {
  if (!id || !id.startsWith(KASSALAPP_STORE_PREFIX)) return null;
  const c = chainInfo(id.slice(KASSALAPP_STORE_PREFIX.length));
  return c ? storeName(c.label) : null;
}

/** Andel av katalogvarene som må ha fersk pris før kjeden kan velges som «butikk med ekte pris». */
export const MIN_FRESH_SHARE = 0.5;
export interface ChainPriceStatus extends ChainCoverage { selectable: boolean }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const valid = (e: PriceApiEntry, products: Set<string>) =>
  !!e && typeof e.product === 'string' && products.has(e.product) && typeof e.chain === 'string' && !!chainInfo(e.chain)
  && Number.isInteger(e.ore) && e.ore > 0 && e.ore < 100_000_000 && typeof e.observed === 'string' && DATE.test(e.observed);

/**
 * Katalogen med Kassalapp-kjeder som kan velges, og dekning per kjede mot handledagen. Uten brukbart svar: samme
 * katalog (samme objekt), så planmotoren får nøyaktig samme inndata som uten Kassalapp. Demobutikker og demopriser står
 * uendret og er fortsatt merket som demodata.
 */
export function withKassalapp(base: Catalog, r: PriceApiResponse | null | undefined, shopDate: string): { catalog: Catalog; chains: ChainPriceStatus[] } {
  const ok = r && r.status === 'ok' && Array.isArray(r.prices) && Array.isArray(r.mapped);
  const products = new Set(base.products.map((p) => p.id));
  const mapped = ok ? r.mapped.filter((p) => typeof p === 'string' && products.has(p)) : [];
  const entries = ok ? r.prices.filter((e) => valid(e, products)) : [];
  const coverage = priceCoverage(entries.map((e) => ({ product: e.product, chain: e.chain, observed: e.observed, status: 'godkjent' as const, packOk: true })), mapped, shopDate);
  const chains = coverage.map((c) => ({ ...c, selectable: c.fresh > 0 && c.fresh >= c.mapped * MIN_FRESH_SHARE }));
  const picked = chains.filter((c) => c.selectable);
  if (!picked.length) return { catalog: base, chains };
  const ids = new Set(picked.map((c) => c.chain));
  const stores: Store[] = picked.map((c) => ({ id: kassalappStoreId(c.chain), name: storeName(c.label), scope: 'kjede' }));
  const prices: PriceObs[] = entries.filter((e) => ids.has(e.chain)).map((e) => ({
    productId: e.product, storeId: kassalappStoreId(e.chain), ore: e.ore, status: 'ordinær', source: KASSALAPP_CREDIT, observed: e.observed,
  }));
  return { catalog: { ...base, stores: [...base.stores, ...stores], prices: [...base.prices, ...prices] }, chains };
}

/** Henter kjedeprisene. Kaster ved nettverksfeil eller feilstatus; appen planlegger da med demobutikkene alene. */
export async function fetchPrices(signal?: AbortSignal): Promise<PriceApiResponse> {
  const res = await fetch('/api/priser', { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as PriceApiResponse;
}
