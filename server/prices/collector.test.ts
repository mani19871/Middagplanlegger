// Periodisk henting av ordinære priser fra Kassalapp (server/prices/collector.ts): kallbudsjett, minst 1 s mellom kall,
// stopp ved første 429/403, bakoff ved andre feil, oppbevaring, aldri nøkkel i loggen. Falsk kilde og klokke, ingen nett.
import { describe, expect, it } from 'vitest';
import { rawListing } from '../../src/prices/fixtures';
import { parseListing, type KassalappListing } from '../../src/prices/kassalapp';
import { CallBudget } from '../offers/collector';
import { KassalappError, KassalappStopError } from './kassalapp';
import { MIN_GAP_MS, startPriceCollector, type PriceSearch } from './collector';
import { SqlitePriceStore } from './sqlite';

const TOKEN = 'SYNTETISK-NØKKEL-SKAL-ALDRI-VISES';
const L = (id: number, over: Record<string, unknown> = {}): KassalappListing => parseListing(rawListing({ id, ...over }))!;

function harness(search: PriceSearch, o: { terms?: string[]; maxCalls?: number; retentionDays?: number; store?: SqlitePriceStore } = {}) {
  let clock = Date.parse('2026-12-15T09:00:00.000Z');
  const sleeps: number[] = [];
  const delays: number[] = [];
  const logs: string[] = [];
  let pending: (() => void) | null = null;
  const store = o.store ?? new SqlitePriceStore(':memory:');
  const budget = new CallBudget(o.maxCalls ?? 100, () => new Date(clock).toISOString().slice(0, 10));
  const job = startPriceCollector({
    search, terms: o.terms ?? ['spagetti', 'kjøttdeig', 'melk'], store, budget, now: () => new Date(clock).toISOString(), log: (m) => logs.push(m),
    intervalMs: 24 * 3_600_000, retryMs: 10 * 60_000, retentionDays: o.retentionDays ?? 30,
    sleep: async (ms) => { sleeps.push(ms); clock += ms; },
    schedule: (fn, ms) => { delays.push(ms); pending = fn; return () => { pending = null; }; },
  });
  return { job, store, sleeps, delays, logs, budget, advance: (ms: number) => { clock += ms; }, tick: async () => { const f = pending; pending = null; f?.(); await job.idle(); } };
}

describe('startPriceCollector', () => {
  it('ett søk per søkeord, minst 1 s mellom kallene, lagrer med Kassalapps dato og planlegger neste runde om et døgn', async () => {
    const called: string[] = [];
    const h = harness(async (t) => { called.push(t); return { listings: [L(called.length)], more: false }; });
    await h.job.idle();
    expect(called).toEqual(['spagetti', 'kjøttdeig', 'melk']);
    expect(MIN_GAP_MS).toBeGreaterThanOrEqual(1000);
    expect(h.sleeps).toEqual([MIN_GAP_MS, MIN_GAP_MS]); // mellom kallene, ikke før det første
    expect((await h.store.all(10)).map((r) => r.observed)).toEqual(['2026-12-14', '2026-12-14', '2026-12-14']);
    expect(await h.store.lastFetch()).toBe('2026-12-15T09:00:00.000Z');
    expect(h.delays).toEqual([24 * 3_600_000]);
    expect(h.job.state()).toMatchObject({ failures: 0, lastOk: '2026-12-15T09:00:00.000Z' });
  });
  it('like søkeord hentes bare én gang per runde', async () => {
    const called: string[] = [];
    const h = harness(async (t) => { called.push(t); return { listings: [], more: false }; }, { terms: ['kjøttdeig', 'kjøttdeig', 'melk'] });
    await h.job.idle();
    expect(called).toEqual(['kjøttdeig', 'melk']);
  });
  it('kallbudsjettet stopper runden før grensen: ingen kall over budsjettet, og det som er hentet lagres', async () => {
    let n = 0;
    const h = harness(async () => { n++; return { listings: [L(n)], more: false }; }, { maxCalls: 2 });
    await h.job.idle();
    expect(n).toBe(2);
    expect(await h.store.counts()).toMatchObject({ observations: 2 });
    expect(h.logs.join('\n')).toMatch(/kallgrense/);
    expect(h.delays).toEqual([24 * 3_600_000]); // ingen bakoff-hamring
  });
  it('stopper ved første 429 eller 403: ingen flere kall i runden, ingen ny prøving før neste intervall', async () => {
    for (const status of [429, 403]) {
      let n = 0;
      const h = harness(async () => { n++; if (n === 2) throw new KassalappStopError(status); return { listings: [L(n)], more: false }; });
      await h.job.idle();
      expect(n).toBe(2);
      expect(h.delays).toEqual([24 * 3_600_000]);
      expect(h.logs.join('\n')).toMatch(new RegExp(`stoppet \\(${status}\\)`));
      expect(await h.store.counts()).toMatchObject({ observations: 1 }); // det som kom før stoppet, lagres
      expect(await h.store.lastFetch()).toBeNull(); // runden regnes ikke som vellykket
    }
  });
  it('andre feil: bakoff 10, 20, 40 … minutter, aldri over intervallet; loggen får bare feilens navn, aldri nøkkel eller melding', async () => {
    const h = harness(async () => { const e = new KassalappError(500); e.message += ` ${TOKEN}`; throw e; });
    await h.job.idle();
    await h.tick();
    await h.tick();
    expect(h.delays).toEqual([10 * 60_000, 20 * 60_000, 40 * 60_000]);
    expect(h.job.state().failures).toBe(3);
    expect(h.logs.join('\n')).not.toContain(TOKEN);
    expect(h.logs.join('\n')).toMatch(/pris-feil: KassalappError/);
  });
  it('flere sider enn første: telles og logges som avkortet (ingen flere kall)', async () => {
    const h = harness(async (t) => ({ listings: [], more: t === 'melk' }));
    await h.job.idle();
    expect(h.logs.join('\n')).toMatch(/1 søk avkortet/);
  });
  it('oppbevaring i hver runde, også når hentingen feiler', async () => {
    const store = new SqlitePriceStore(':memory:');
    await store.record([L(1)], '2026-10-01T09:00:00.000Z');
    const h = harness(async () => { throw new KassalappStopError(429); }, { store, retentionDays: 30 });
    await h.job.idle();
    expect(await store.counts()).toMatchObject({ observations: 0 });
  });
});
