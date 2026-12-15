// Lagring av ordinære priser fra Kassalapp (server/prices/sqlite.ts): idempotent på (kilde, id), observasjonsdato fra
// Kassalapp (aldri lesetiden), eldre overskriver aldri nyere, grenser, oppbevaring og ingen persondata. SYNTETISKE data.
import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rawListing } from '../../src/prices/fixtures';
import { parseListing, type KassalappListing } from '../../src/prices/kassalapp';
import { SqlitePriceStore } from './sqlite';

const L = (over: Record<string, unknown> = {}): KassalappListing => parseListing(rawListing(over))!;
const AT = '2026-12-15T09:30:00.000Z';

describe('SqlitePriceStore', () => {
  it('samme oppføring to ganger gir én rad (idempotent på kilde og id)', async () => {
    const s = new SqlitePriceStore(':memory:');
    expect(await s.record([L()], AT)).toEqual({ inserted: 1, updated: 0, seen: 0, skipped: 0 });
    expect(await s.record([L()], '2026-12-15T15:30:00.000Z')).toEqual({ inserted: 0, updated: 0, seen: 1, skipped: 0 });
    const rows = await s.all(100);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'kassalapp', id: '900001', ean: '0000000000017', chain: 'MENY', code: 'MENY_NO', priceOre: 2190, amount: 500, unit: 'g' });
  });
  it('observasjonsdatoen er Kassalapps prisdato, aldri tidspunktet vi leste den', async () => {
    const s = new SqlitePriceStore(':memory:');
    await s.record([L()], AT);
    await s.record([L()], '2026-12-20T09:00:00.000Z'); // lest igjen fem dager senere, samme prisdato
    const [r] = await s.all(10);
    expect([r.observed, r.firstObserved]).toEqual(['2026-12-14', '2026-12-14']);
    expect(r.received).toBe('2026-12-20T09:00:00.000Z'); // bare til oppbevaring, aldri som observasjon
  });
  it('ny kontroll med samme pris flytter observasjonsdatoen fram; ny pris gir nytt innhold og ny første observasjon', async () => {
    const s = new SqlitePriceStore(':memory:');
    await s.record([L()], AT);
    expect(await s.record([L({ price_history: [{ price: 21.9, date: '2026-12-15T07:00:00Z' }] })], '2026-12-15T10:00:00.000Z')).toMatchObject({ seen: 1 });
    let [r] = await s.all(10);
    expect([r.priceOre, r.observed, r.firstObserved]).toEqual([2190, '2026-12-15', '2026-12-14']);
    expect(await s.record([L({ price_history: [{ price: 19.9, date: '2026-12-16T07:00:00Z' }] })], '2026-12-16T10:00:00.000Z')).toMatchObject({ updated: 1 });
    [r] = await s.all(10);
    expect([r.priceOre, r.observed, r.firstObserved]).toEqual([1990, '2026-12-16', '2026-12-16']);
  });
  it('en eldre observasjon overskriver aldri en nyere (ankomstrekkefølge spiller ingen rolle)', async () => {
    const s = new SqlitePriceStore(':memory:');
    await s.record([L({ price_history: [{ price: 19.9, date: '2026-12-16T07:00:00Z' }] })], '2026-12-16T10:00:00.000Z');
    expect(await s.record([L()], '2026-12-16T11:00:00.000Z')).toMatchObject({ skipped: 1 });
    const [r] = await s.all(10);
    expect([r.priceOre, r.observed]).toEqual([1990, '2026-12-16']);
  });
  it('en prisdato etter mottaket (klokkefeil hos kilden) settes til mottaksdatoen', async () => {
    const s = new SqlitePriceStore(':memory:');
    await s.record([L({ price_history: [{ price: 21.9, date: '2027-03-01T07:00:00Z' }] })], AT);
    expect((await s.all(10))[0].observed).toBe('2026-12-15');
  });
  it('lagrer ikke legemidler, ukjente kjeder, rader uten pris eller dato, eller for lange id-er', async () => {
    const s = new SqlitePriceStore(':memory:');
    const r = await s.record([
      L({ is_medicine: true }), L({ id: 900002, store: { code: 'ENGROSSNETT_NO' } }), L({ id: 900003, price_history: [] }),
      { ...L({ id: 900004 }), id: '1'.repeat(41) },
    ], AT);
    expect(r).toEqual({ inserted: 0, updated: 0, seen: 0, skipped: 4 });
    expect(await s.all(10)).toEqual([]);
  });
  it('tak på antall rader: nye avvises over taket, eksisterende oppdateres fortsatt', async () => {
    const s = new SqlitePriceStore(':memory:', { maxRows: 2 });
    expect(await s.record([L({ id: 1 }), L({ id: 2 }), L({ id: 3 })], AT)).toMatchObject({ inserted: 2, skipped: 1 });
    expect(await s.record([L({ id: 1, price_history: [{ price: 9, date: '2026-12-15T08:00:00Z' }] })], AT)).toMatchObject({ updated: 1 });
  });
  it('oppbevaring: sletter rader vi ikke har fått fra Kassalapp siden grensen, uansett prisdato', async () => {
    const s = new SqlitePriceStore(':memory:');
    await s.record([L({ id: 1 }), L({ id: 2, price_history: [{ price: 30, date: '2024-05-05T08:00:00Z' }] })], '2026-11-01T09:00:00.000Z');
    await s.record([L({ id: 2, price_history: [{ price: 30, date: '2024-05-05T08:00:00Z' }] })], '2026-12-15T09:00:00.000Z');
    expect(await s.deleteNotReceivedSince('2026-11-15T00:00:00.000Z', 100)).toBe(1);
    // Den gamle Rema-prisen (2024) står igjen fordi vi fikk den nå; den blir estimat i appen, aldri dagens pris.
    expect((await s.all(10)).map((r) => [r.id, r.observed])).toEqual([['2', '2024-05-05']]);
  });
  it('ingen persondata: tabellene har bare pris- og produktfelt, og egen fil ved siden av tilbudslageret', async () => {
    const path = join(mkdtempSync(join(tmpdir(), 'priser-')), 'priser.sqlite');
    const s = new SqlitePriceStore(path);
    await s.record([L()], AT);
    await s.setLastFetch(AT);
    await s.close();
    const db = new DatabaseSync(path);
    const cols = (t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as { name: string }[]).map((c) => c.name).sort();
    expect((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all() as { name: string }[]).map((t) => t.name)).toEqual(['price_meta', 'price_observations']);
    expect(cols('price_observations')).toEqual(['amount', 'chain', 'code', 'content', 'ean', 'first_observed', 'id', 'name', 'observed', 'price_ore', 'received', 'source', 'unit'].sort());
    expect(cols('price_meta')).toEqual(['key', 'value']);
    db.close();
  });
  it('siste henting og tellinger uten innhold', async () => {
    const s = new SqlitePriceStore(':memory:');
    expect(await s.lastFetch()).toBeNull();
    await s.record([L({ id: 1 }), L({ id: 2, store: { code: 'KIWI' } })], AT);
    await s.setLastFetch(AT);
    expect(await s.lastFetch()).toBe(AT);
    expect(await s.counts()).toEqual({ observations: 2, chains: 2 });
  });
});
