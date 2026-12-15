// PriceStore med node:sqlite i en egen databasefil (PRICE_DB, standard $DATA_DIR/priser.sqlite): ikke synk-databasen og
// ikke tilbudsfila. Ingen husstand, ingen enhet, ingen persondata: bare kjedepriser slik Kassalapp viste dem.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { osloDate } from '../../src/engine/oslo';
import type { Unit } from '../../src/engine/types';
import { chainFromCode, KASSALAPP_SOURCE, type KassalappListing } from '../../src/prices/kassalapp';
import { PRICE_LIMITS, type PriceObservation, type PriceRecordResult, type PriceStore } from './types';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS price_observations (
  source TEXT NOT NULL, id TEXT NOT NULL, ean TEXT, chain TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL,
  price_ore INTEGER NOT NULL, amount REAL, unit TEXT, observed TEXT NOT NULL, first_observed TEXT NOT NULL,
  content TEXT NOT NULL, received TEXT NOT NULL,
  PRIMARY KEY (source, id));
CREATE INDEX IF NOT EXISTS price_observations_received ON price_observations (received);
CREATE TABLE IF NOT EXISTS price_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const UNITS: Unit[] = ['g', 'ml', 'stk'];

interface Row {
  source: string; id: string; ean: string | null; chain: string; code: string; name: string; price_ore: number;
  amount: number | null; unit: string | null; observed: string; first_observed: string; content: string; received: string;
}
const toObs = (r: Row): PriceObservation => ({
  source: r.source, id: r.id, ean: r.ean, chain: r.chain, code: r.code, name: r.name, priceOre: r.price_ore,
  amount: r.amount, unit: (r.unit as Unit | null) ?? null, observed: r.observed, firstObserved: r.first_observed, received: r.received,
});

export class SqlitePriceStore implements PriceStore {
  private db: DatabaseSync;
  private maxRows: number;
  constructor(path = ':memory:', opts: { maxRows?: number } = {}) {
    this.db = new DatabaseSync(path);
    this.maxRows = opts.maxRows ?? PRICE_LIMITS.maxRows;
    this.db.exec('PRAGMA busy_timeout = 5000;');
    if (path !== ':memory:') this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec(SCHEMA);
  }

  private tx<T>(f: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try { const r = f(); this.db.exec('COMMIT'); return r; } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  async record(listings: KassalappListing[], receivedAt: string): Promise<PriceRecordResult> {
    const out: PriceRecordResult = { inserted: 0, updated: 0, seen: 0, skipped: 0 };
    const today = osloDate(receivedAt);
    const received = new Date(Date.parse(receivedAt)).toISOString();
    const get = this.db.prepare('SELECT content, observed FROM price_observations WHERE source = ? AND id = ?');
    const count = this.db.prepare('SELECT COUNT(*) AS n FROM price_observations');
    const ins = this.db.prepare(`INSERT INTO price_observations (source, id, ean, chain, code, name, price_ore, amount, unit, observed, first_observed, content, received)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const upd = this.db.prepare(`UPDATE price_observations SET ean = ?, chain = ?, code = ?, name = ?, price_ore = ?, amount = ?, unit = ?, observed = ?,
      first_observed = ?, content = ?, received = ? WHERE source = ? AND id = ?`);
    const seen = this.db.prepare('UPDATE price_observations SET observed = ?, received = ? WHERE source = ? AND id = ?');
    const touch = this.db.prepare('UPDATE price_observations SET received = ? WHERE source = ? AND id = ?');
    this.tx(() => {
      let rows = (count.get() as { n: number }).n;
      for (const l of listings.slice(0, PRICE_LIMITS.perRecord)) {
        const chain = chainFromCode(l.code);
        const ok = today && chain && !l.medicine && typeof l.id === 'string' && /^\d{1,20}$/.test(l.id)
          && Number.isInteger(l.priceOre) && l.priceOre! > 0 && l.priceOre! < 100_000_000 && typeof l.observed === 'string' && DATE.test(l.observed)
          && (l.unit === null || UNITS.includes(l.unit)) && (l.amount === null || (Number.isFinite(l.amount) && l.amount > 0));
        if (!ok) { out.skipped++; continue; }
        // En prisdato etter mottaket kan ikke stemme: mottaksdatoen (aldri senere enn den).
        const observed = l.observed! > today! ? today! : l.observed!;
        const name = [...l.name].slice(0, PRICE_LIMITS.name).join('');
        const fields = [l.ean, chain.chain, l.code, name, l.priceOre, l.amount, l.unit] as const;
        const content = createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 16);
        const cur = get.get(KASSALAPP_SOURCE, l.id) as { content: string; observed: string } | undefined;
        if (!cur) {
          if (rows >= this.maxRows) { out.skipped++; continue; }
          ins.run(KASSALAPP_SOURCE, l.id, ...fields, observed, observed, content, received);
          rows++; out.inserted++;
        } else if (observed < cur.observed) {
          out.skipped++; // eldre observasjon: den nyere står
        } else if (content === cur.content) {
          seen.run(observed, received, KASSALAPP_SOURCE, l.id); out.seen++;
        } else if (observed === cur.observed) {
          touch.run(received, KASSALAPP_SOURCE, l.id); out.skipped++; // samme dag, annet innhold: første versjon står
        } else {
          upd.run(...fields, observed, observed, content, received, KASSALAPP_SOURCE, l.id); out.updated++;
        }
      }
      out.skipped += Math.max(0, listings.length - PRICE_LIMITS.perRecord);
    });
    return out;
  }

  async all(limit: number): Promise<PriceObservation[]> {
    const n = Math.max(0, Math.min(Math.floor(limit), PRICE_LIMITS.maxRows));
    return (this.db.prepare('SELECT * FROM price_observations ORDER BY source, id LIMIT ?').all(n) as unknown as Row[]).map(toObs);
  }

  async deleteNotReceivedSince(before: string, limit: number): Promise<number> {
    return this.tx(() => Number(this.db.prepare(`DELETE FROM price_observations WHERE rowid IN (
      SELECT rowid FROM price_observations WHERE received < ? LIMIT ?)`).run(before, limit).changes));
  }

  async lastFetch(): Promise<string | null> {
    return (this.db.prepare("SELECT value FROM price_meta WHERE key = 'last_fetch'").get() as { value: string } | undefined)?.value ?? null;
  }
  async setLastFetch(at: string): Promise<void> {
    this.db.prepare("INSERT INTO price_meta (key, value) VALUES ('last_fetch', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(at);
  }
  async counts() {
    const r = this.db.prepare('SELECT COUNT(*) AS n, COUNT(DISTINCT chain) AS c FROM price_observations').get() as { n: number; c: number };
    return { observations: r.n, chains: r.c };
  }
  async ping() { this.db.prepare('SELECT 1').get(); }
  async close() { this.db.close(); }
}
