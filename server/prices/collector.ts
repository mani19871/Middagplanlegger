// Periodisk henting av ordinære priser fra Kassalapp til prislageret (server/prices/sqlite.ts). Én runde ved oppstart,
// deretter hver `intervalMs` (PRICE_REFRESH_HOURS, standard 24 t: Kassalapp oppdaterer én gang i døgnet). Ett søk per
// søkeord i mappingfilen, minst MIN_GAP_MS mellom kallene, og et eget kallbudsjett (PRICE_MAX_CALLS_PER_DAY). Første 429
// eller 403 stopper runden, og neste forsøk er først etter et helt intervall. Andre feil: bakoff (10, 20, 40 … minutter,
// aldri over intervallet). Loggen får bare feilens navn og statuskode, aldri nøkkel, adresse eller svartekst.
// Klokke, søvn og timer settes inn, så alt kan testes uten nett.
import type { KassalappListing } from '../../src/prices/kassalapp';
import { BudgetExceededError, type CallBudget } from '../offers/collector';
import { KassalappError, KassalappStopError } from './kassalapp';
import type { PriceStore } from './types';

/** Minst så lang pause mellom to kall mot Kassalapp. */
export const MIN_GAP_MS = 1100;
const DAY_MS = 86_400_000;
const BATCH = 1000;
const MAX_TIMEOUT_MS = 2 ** 31 - 1;

export type PriceSearch = (term: string) => Promise<{ listings: KassalappListing[]; more: boolean }>;
export interface PriceCollectorOptions {
  search: PriceSearch;
  /** Søkeordene (fra src/data/price-map.json). Like søkeord hentes én gang. */
  terms: string[];
  store: PriceStore;
  budget: CallBudget;
  now: () => string;
  log?: (m: string) => void;
  intervalMs: number; retryMs: number;
  /** Rader vi ikke har fått fra Kassalapp på så mange dager, slettes i hver runde. 0 = aldri. */ retentionDays: number;
  sleep?: (ms: number) => Promise<void>;
  schedule?: (fn: () => void, ms: number) => () => void;
}
export interface PriceCollectorState { lastOk: string | null; failures: number; running: boolean }
export interface PriceCollector { state(): PriceCollectorState; runNow(): Promise<void>; idle(): Promise<void>; stop(): void }

export async function prunePrices(store: PriceStore, days: number, now: string): Promise<number> {
  if (!(days > 0)) return 0;
  const before = new Date(Date.parse(now) - days * DAY_MS).toISOString();
  let deleted = 0;
  for (let n = BATCH; n === BATCH;) { n = await store.deleteNotReceivedSince(before, BATCH); deleted += n; }
  return deleted;
}

/** Oppbevaring uten innsamler (KASSALAPP_FETCH av): én runde nå og deretter hver 6. time. */
export function startPriceRetention(o: { store: PriceStore; days: number; now: () => string; log?: (m: string) => void }) {
  const log = o.log ?? ((m: string) => console.log(m));
  if (!(o.days > 0)) return { first: Promise.resolve(0), stop: () => {} };
  const round = () => prunePrices(o.store, o.days, o.now()).then((n) => { if (n) log(`Priser: ${n} gamle slettet.`); return n; })
    .catch((e: unknown) => { log(`pris-oppbevaring-feil: ${e instanceof Error ? e.name : typeof e}`); return 0; });
  const first = round();
  const timer = setInterval(() => { void round(); }, 6 * 3_600_000);
  timer.unref?.();
  return { first, stop: () => clearInterval(timer) };
}

const errName = (e: unknown) => (e instanceof KassalappError ? `${e.name} (${e.status})` : e instanceof Error ? e.name : typeof e);

export function startPriceCollector(o: PriceCollectorOptions): PriceCollector {
  const log = o.log ?? ((m: string) => console.log(m));
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); t.unref?.(); }));
  const schedule = o.schedule ?? ((fn, ms) => { const t = setTimeout(fn, Math.min(ms, MAX_TIMEOUT_MS)); t.unref?.(); return () => clearTimeout(t); });
  const terms = [...new Set(o.terms.map((t) => t.trim()).filter(Boolean))];
  const st: PriceCollectorState = { lastOk: null, failures: 0, running: false };
  let current: Promise<void> | null = null;
  let cancel: (() => void) | null = null;
  let stopped = false;

  const next = (ms: number) => { if (!stopped) cancel = schedule(() => { void run(); }, ms); };
  const prune = async () => {
    try { return await prunePrices(o.store, o.retentionDays, o.now()); } catch (e) { log(`pris-oppbevaring-feil: ${errName(e)}`); return 0; }
  };

  async function round() {
    const at = o.now();
    let listings: KassalappListing[] = [];
    let truncated = 0;
    let calls = 0;
    // Det som er hentet før en stopp eller feil, lagres likevel (observasjonsdatoen er Kassalapps, ikke vår).
    const save = async () => (listings.length ? o.store.record(listings, o.now()) : { inserted: 0, updated: 0, seen: 0, skipped: 0 });
    try {
      for (const term of terms) {
        o.budget.take();
        if (calls > 0) await sleep(MIN_GAP_MS);
        calls++;
        const r = await o.search(term);
        listings = listings.concat(r.listings);
        if (r.more) truncated++;
      }
      const r = await save();
      await o.store.setLastFetch(at);
      st.lastOk = at; st.failures = 0;
      const deleted = await prune();
      log(`Priser: ${calls} søk mot Kassalapp, ${listings.length} rader (${r.inserted} nye, ${r.updated} endret, ${r.seen} sett igjen${r.skipped ? `, ${r.skipped} ikke lagret` : ''})${truncated ? `, ${truncated} søk avkortet` : ''}${deleted ? `, ${deleted} gamle slettet` : ''}.`);
      next(o.intervalMs);
    } catch (e) {
      try { await save(); } catch (e2) { log(`pris-lager-feil: ${errName(e2)}`); }
      await prune();
      if (e instanceof BudgetExceededError) {
        log('Priser: dagens kallgrense mot Kassalapp er nådd (PRICE_MAX_CALLS_PER_DAY); venter.');
        next(o.intervalMs);
        return;
      }
      if (e instanceof KassalappStopError) {
        // Kallgrense eller ikke tillatt hos Kassalapp: ingen ny prøving før neste intervall.
        log(`Priser: Kassalapp stoppet (${e.status}); ingen nye kall før neste runde.`);
        st.failures++;
        next(o.intervalMs);
        return;
      }
      st.failures++;
      log(`pris-feil: ${errName(e)} (forsøk ${st.failures})`);
      next(Math.min(o.retryMs * 2 ** (st.failures - 1), o.intervalMs));
    }
  }

  function run(): Promise<void> {
    if (current || stopped) return current ?? Promise.resolve();
    cancel?.(); cancel = null;
    st.running = true;
    current = round().finally(() => { st.running = false; current = null; });
    return current;
  }

  void run();
  return {
    state: () => ({ ...st }),
    runNow: run,
    idle: async () => { while (current) await current; },
    stop: () => { stopped = true; cancel?.(); cancel = null; },
  };
}
