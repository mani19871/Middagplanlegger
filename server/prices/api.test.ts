// GET /api/priser (server/prices/api.ts): bare godkjente koblinger, ingen rådata fra Kassalapp, faste grenser og feilsvar.
// Se docs/sikkerhet.md (S24). SYNTETISKE data og fast klokke.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { catalog } from '../../src/data/catalog';
import type { PriceApiResponse } from '../../src/prices/client';
import { rawListing, testMap } from '../../src/prices/fixtures';
import { parseListing } from '../../src/prices/kassalapp';
import { API_CSP, createApp } from '../app';
import { createPricesApi, type PricesApiOptions } from './api';
import { SqlitePriceStore } from './sqlite';

const L = (over: Record<string, unknown> = {}) => parseListing(rawListing(over))!;
let server: Server | null = null;
afterEach(async () => { if (server) await new Promise<void>((r) => { server!.closeAllConnections(); server!.close(() => r()); }); server = null; });

async function start(opts: Partial<PricesApiOptions> = {}) {
  const store = (opts.store ?? new SqlitePriceStore(':memory:')) as SqlitePriceStore;
  let clock = Date.parse('2026-12-15T10:00:00.000Z');
  const logs: string[] = [];
  const api = createPricesApi({ store, map: testMap(), catalog, enabled: true, now: () => new Date(clock).toISOString(), collector: () => ({ failures: 0 }), log: (m) => logs.push(m), ...opts });
  const dist = mkdtempSync(join(tmpdir(), 'dist-'));
  server = createServer(createApp({ dist, handlers: [api], log: (m) => logs.push(m) }));
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
  return { store, base, logs, advance: (ms: number) => { clock += ms; } };
}
const filled = async (t: Awaited<ReturnType<typeof start>>) => {
  await t.store.record([
    L(), // godkjent strekkode, riktig pakning (Meny)
    L({ id: 900002, store: { code: 'REMA_1000' }, price_history: [{ price: 15, date: '2024-05-05T08:00:00Z' }] }), // samme vare, gammel pris
    L({ id: 900003, ean: '0000000000024', name: 'SYNTETISK Spagetti 500g annet merke' }), // bare kandidat
    L({ id: 900004, ean: '0000000000099' }), // avvist
    L({ id: 900005, store: { code: 'SPAR_NO' }, weight: 1, weight_unit: 'kg' }), // godkjent strekkode, feil pakning
  ], '2026-12-15T09:00:00.000Z');
  await t.store.setLastFetch('2026-12-15T09:00:00.000Z');
};

describe('GET /api/priser', () => {
  it('gir bare godkjente koblinger: katalogvare, kjede, øre og Kassalapps dato; også gamle priser (appen gjør dem til estimat)', async () => {
    const t = await start();
    await filled(t);
    const res = await fetch(`${t.base}/api/priser`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('content-security-policy')).toBe(API_CSP);
    const body = (await res.json()) as PriceApiResponse;
    expect(body).toEqual({
      status: 'ok', error: null, source: 'kassalapp', credit: 'Kassalapp (kassal.app)', observed: '2026-12-15T09:00:00.000Z',
      mapped: ['kd400', 'pasta500'], truncated: false,
      prices: [{ product: 'pasta500', chain: 'MENY', ore: 2190, observed: '2026-12-14' }, { product: 'pasta500', chain: 'REMA 1000', ore: 1500, observed: '2024-05-05' }],
    });
  });
  it('ingen rådata fra Kassalapp i svaret: ingen produktnavn, strekkoder, id-er, bilder eller allergener', async () => {
    const t = await start();
    await filled(t);
    const text = await (await fetch(`${t.base}/api/priser`)).text();
    for (const s of ['SYNTETISK', '0000000000017', '900001', 'syntetisk:', 'gluten', 'MENY_NO']) expect(text).not.toContain(s);
  });
  it('før første henting: «loading»; henting av: «av»; feil uten noen vellykket henting: «error» med fast tekst', async () => {
    expect(((await (await fetch(`${(await start()).base}/api/priser`)).json()) as PriceApiResponse).status).toBe('loading');
    await new Promise<void>((r) => { server!.closeAllConnections(); server!.close(() => r()); }); server = null;
    expect(((await (await fetch(`${(await start({ enabled: false })).base}/api/priser`)).json()) as PriceApiResponse)).toMatchObject({ status: 'av', prices: [] });
    await new Promise<void>((r) => { server!.closeAllConnections(); server!.close(() => r()); }); server = null;
    expect(((await (await fetch(`${(await start({ collector: () => ({ failures: 2 }) })).base}/api/priser`)).json()) as PriceApiResponse)).toMatchObject({ status: 'error', error: 'Kjedepriser er ikke tilgjengelige akkurat nå.', prices: [] });
  });
  it('bare GET og HEAD (405 med Allow), ingen spørreparametre (400), ingen undersider (404)', async () => {
    const t = await start();
    await filled(t);
    const post = await fetch(`${t.base}/api/priser`, { method: 'POST', body: '{}' });
    expect([post.status, post.headers.get('allow')]).toEqual([405, 'GET, HEAD']);
    expect((await fetch(`${t.base}/api/priser?kjede=MENY`)).status).toBe(400);
    const head = await fetch(`${t.base}/api/priser`, { method: 'HEAD' });
    expect([head.status, await head.text()]).toEqual([200, '']);
    const sub = await fetch(`${t.base}/api/priser/MENY`);
    expect(sub.status).toBe(404);
    expect(await sub.json()).toEqual({ error: 'ikke_funnet', message: 'Fant ikke det du ba om.' });
  });
  it('størrelsesgrense: høyst maxPrices rader, og «truncated» sier fra', async () => {
    const t = await start({ maxPrices: 1 });
    await filled(t);
    const body = (await (await fetch(`${t.base}/api/priser`)).json()) as PriceApiResponse;
    expect([body.prices.length, body.truncated]).toEqual([1, true]);
  });
  it('lagringsfeil: 500 med fast tekst, loggen får bare feilens navn', async () => {
    const store = new SqlitePriceStore(':memory:');
    store.lastFetch = async () => { throw new TypeError('hemmelig sti /data/priser.sqlite'); };
    const t = await start({ store });
    const res = await fetch(`${t.base}/api/priser`);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'serverfeil', message: 'Noe gikk galt på serveren.' });
    expect(t.logs.join('\n')).toContain('pris-lager-feil: TypeError');
    expect(t.logs.join('\n')).not.toContain('hemmelig');
  });
  it('svaret bygges én gang per dag og henting (ingen ny spørring per kall)', async () => {
    const t = await start();
    await filled(t);
    let reads = 0;
    const all = t.store.all.bind(t.store);
    t.store.all = async (n) => { reads++; return all(n); };
    for (let i = 0; i < 3; i++) await fetch(`${t.base}/api/priser`);
    expect(reads).toBe(1);
    t.advance(24 * 3_600_000);
    await fetch(`${t.base}/api/priser`);
    expect(reads).toBe(2);
  });
});
