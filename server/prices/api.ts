// Lese-endepunkt for ordinære kjedepriser fra Kassalapp: GET /api/priser → PriceApiResponse (src/prices/client.ts).
// Anonymt (priser er ikke husstandsdata), bare GET/HEAD, ingen parametre, ratebegrenset per IP, høyst `maxPrices` rader.
// Bare godkjente koblinger (src/data/price-map.json, src/prices/mapping.ts): katalogvare, kjede, øre og Kassalapps dato.
// Ingen produktnavn, strekkoder, id-er, bilder eller annet fra Kassalapp (ingen videreformidling av rådata;
// docs/kassalapp-vilkar.md). Feilsvar er faste norske tekster; loggen får bare feilens navn. Se docs/sikkerhet.md (S24).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { osloDate } from '../../src/engine/oslo';
import type { Catalog } from '../../src/engine/types';
import type { PriceApiEntry, PriceApiResponse } from '../../src/prices/client';
import { KASSALAPP_CREDIT } from '../../src/prices/kassalapp';
import { mappedProducts, matchListing, type PriceMap } from '../../src/prices/mapping';
import { ipKey, RateLimiter } from '../sync/rateLimit';
import type { PriceObservation, PriceStore } from './types';

export const PRICES_PATH = '/api/priser';
export interface PricesApiOptions {
  store: PriceStore;
  map: PriceMap;
  catalog: Pick<Catalog, 'products' | 'ingredients'>;
  /** Henting er slått på (KASSALAPP_FETCH=1). Av og tomt lager: «av». */
  enabled: boolean;
  now?: () => string;
  collector: () => { failures: number };
  trustProxy?: boolean;
  /** Kall per IP per minutt. */ perMinute?: number;
  /** Høyst så mange priser i ett svar. */ maxPrices?: number;
  log?: (m: string) => void;
}

/** Godkjente priser av de lagrede radene, sortert på (vare, kjede, dato, øre). Samme regler som dekningsrapporten. */
export function approvedPrices(rows: PriceObservation[], map: PriceMap, catalog: PricesApiOptions['catalog']): PriceApiEntry[] {
  const out: PriceApiEntry[] = [];
  for (const r of rows) {
    const listing = { id: r.id, ean: r.ean, code: r.code, name: r.name, priceOre: r.priceOre, observed: r.observed, amount: r.amount, unit: r.unit, medicine: false };
    for (const m of matchListing(listing, map, catalog)) if (m.status === 'godkjent') out.push({ product: m.product, chain: r.chain, ore: r.priceOre, observed: r.observed });
  }
  const key = (e: PriceApiEntry) => `${e.product}|${e.chain}|${e.observed}|${String(e.ore).padStart(10, '0')}`;
  const uniq = new Map(out.map((e) => [key(e), e]));
  return [...uniq.values()].sort((a, b) => key(a).localeCompare(key(b)));
}

export function createPricesApi(o: PricesApiOptions) {
  const now = o.now ?? (() => new Date().toISOString());
  const log = o.log ?? ((m: string) => console.error(m));
  const perMinute = o.perMinute ?? 60;
  const maxPrices = o.maxPrices ?? 2000;
  const mapped = mappedProducts(o.map);
  const limiter = new RateLimiter();
  let memo: { key: string; body: string } | null = null;

  const send = (res: ServerResponse, status: number, body: unknown, head = false, extra: Record<string, string> = {}) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
    res.end(head ? undefined : typeof body === 'string' ? body : JSON.stringify(body));
  };
  const empty = (status: PriceApiResponse['status'], error: string | null): PriceApiResponse =>
    ({ status, error, source: 'kassalapp', credit: KASSALAPP_CREDIT, observed: null, mapped, prices: [], truncated: false });

  async function build(today: string, last: string | null): Promise<string> {
    if (!last) {
      if (!o.enabled) return JSON.stringify(empty('av', null));
      const failed = o.collector().failures > 0;
      return JSON.stringify(empty(failed ? 'error' : 'loading', failed ? 'Kjedepriser er ikke tilgjengelige akkurat nå.' : null));
    }
    const key = `${today}|${last}`;
    if (memo?.key === key) return memo.body;
    const all = approvedPrices(await o.store.all(Number.MAX_SAFE_INTEGER), o.map, o.catalog);
    const prices = all.slice(0, maxPrices);
    const r: PriceApiResponse = { status: 'ok', error: null, source: 'kassalapp', credit: KASSALAPP_CREDIT, observed: last, mapped, prices, truncated: all.length > prices.length };
    memo = { key, body: JSON.stringify(r) };
    return memo.body;
  }

  return async function handle(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
    const raw = req.url ?? '/';
    if (raw.split('?')[0] !== PRICES_PATH) return false;
    const fwd = o.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').map((x) => x.trim()).filter(Boolean).pop() ?? '' : '';
    const t = Date.parse(now());
    if (!limiter.hit(`ip:${ipKey(fwd || req.socket.remoteAddress || 'ukjent')}`, perMinute, 60_000, t)) {
      send(res, 429, { error: 'for_mange_forespørsler', message: 'For mange forespørsler. Vent litt og prøv igjen.' }, false, { 'Retry-After': '60' });
      return true;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      send(res, 405, { error: 'ugyldig_forespørsel', message: 'Metoden er ikke tillatt.' }, false, { Allow: 'GET, HEAD' });
      return true;
    }
    if (raw.includes('?')) { send(res, 400, { error: 'ugyldig_forespørsel', message: 'Ugyldig forespørsel.' }); return true; }
    try {
      const body = await build(osloDate(new Date(t).toISOString()) ?? '', await o.store.lastFetch());
      send(res, 200, body, req.method === 'HEAD');
    } catch (e) {
      log(`pris-lager-feil: ${e instanceof Error ? e.name : typeof e}`);
      send(res, 500, { error: 'serverfeil', message: 'Noe gikk galt på serveren.' });
    }
    return true;
  };
}
