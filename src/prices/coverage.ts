// Prisdekning per kjede: hvor mange katalogvarer i mappingfilen har fersk pris, bare estimat eller mangler pris.
// Ren og deterministisk; referansedatoen sendes inn (handledagen eller datoen rapporten gjelder). Samme aldersregel som
// motoren (MAX_PRICE_AGE_DAYS i src/engine/prices.ts). Bare tellinger, ingen priser eller produktnavn.
import { isStale } from '../engine/prices';
import { KASSALAPP_CHAINS } from './kassalapp';
import type { MatchStatus } from './mapping';

export interface CoverageRow { product: string; chain: string; observed: string; status: MatchStatus; packOk: boolean }
export interface ChainCoverage {
  chain: string; label: string;
  /** Katalogvarer i mappingfilen. */ mapped: number;
  /** Godkjent pris høyst MAX_PRICE_AGE_DAYS dager eldre enn referansedatoen. */ fresh: number;
  /** Bare eldre godkjente priser (vises som estimat med dato). */ estimat: number;
  /** Ingen godkjent pris. */ mangler: number;
  /** Av de manglende: varer med et fersk forslag med riktig pakning som venter kontroll (ikke pris). */ kandidatFersk: number;
  /** Av de manglende: varer der forslagene med riktig pakning bare har gamle priser. */ kandidatGammel: number;
  /** Av de manglende: varer der alle forslag har feil eller ukjent pakning. */ kunFeilPakning: number;
}

export function priceCoverage(rows: CoverageRow[], mapped: string[], reference: string): ChainCoverage[] {
  const want = new Set(mapped);
  return KASSALAPP_CHAINS.map(({ chain, label }) => {
    const mine = rows.filter((r) => r.chain === chain && want.has(r.product));
    const fresh = new Set<string>(), old = new Set<string>(), cFresh = new Set<string>(), cOld = new Set<string>(), cAny = new Set<string>();
    for (const r of mine) {
      const stale = isStale(r.observed, reference);
      if (r.status === 'godkjent') (stale ? old : fresh).add(r.product);
      else if (r.status === 'kandidat') { cAny.add(r.product); if (r.packOk) (stale ? cOld : cFresh).add(r.product); }
    }
    for (const p of fresh) old.delete(p);
    const missing = [...want].filter((p) => !fresh.has(p) && !old.has(p));
    const kf = missing.filter((p) => cFresh.has(p));
    const kg = missing.filter((p) => !cFresh.has(p) && cOld.has(p));
    const bad = missing.filter((p) => cAny.has(p) && !cFresh.has(p) && !cOld.has(p));
    return { chain, label, mapped: want.size, fresh: fresh.size, estimat: old.size, mangler: missing.length, kandidatFersk: kf.length, kandidatGammel: kg.length, kunFeilPakning: bad.length };
  });
}
