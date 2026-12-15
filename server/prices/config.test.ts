// Innstillinger for Kassalapp-priser (server/prices/config.ts): av som standard, trygge grenser, nøkkelen logges aldri.
import { describe, expect, it } from 'vitest';
import { PRICE_DEFAULTS, priceConfigFrom } from './config';

describe('priceConfigFrom', () => {
  it('standard: henting av (KASSALAPP_FETCH må være 1), egen fil i DATA_DIR, ett døgn, 30 dager, 60 kall', () => {
    const c = priceConfigFrom({ DATA_DIR: '/data' });
    expect(c).toMatchObject({ fetch: false, store: true, db: '/data/priser.sqlite', refreshMs: 24 * 3_600_000, retentionDays: 30, maxCallsPerDay: 60, token: null });
    expect(PRICE_DEFAULTS).toEqual({ refreshHours: 24, retentionDays: 30, maxCallsPerDay: 60 });
    expect(priceConfigFrom({ KASSALAPP_FETCH: 'ja' }).fetch).toBe(false);
    expect(priceConfigFrom({ KASSALAPP_FETCH: '1' }).fetch).toBe(true);
  });
  it('ugyldige verdier gir standard med advarsel uten verdien; ingen «hver time» eller «uendelig» ved skrivefeil', () => {
    const warn: string[] = [];
    const c = priceConfigFrom({ PRICE_REFRESH_HOURS: '1', PRICE_MAX_CALLS_PER_DAY: '5000', PRICE_RETENTION_DAYS: '-1', KASSALAPP_TOKEN: 'SYNTETISK-NØKKEL' }, (m) => warn.push(m));
    expect([c.refreshMs, c.maxCallsPerDay, c.retentionDays]).toEqual([24 * 3_600_000, 60, 30]);
    expect(warn).toHaveLength(3);
    expect(warn.join('\n')).not.toContain('SYNTETISK-NØKKEL');
    expect(c.token).toBe('SYNTETISK-NØKKEL');
  });
  it('tom nøkkel er ingen nøkkel; PRICE_STORE=0 slår av lagringen', () => {
    expect(priceConfigFrom({ KASSALAPP_TOKEN: '  ' }).token).toBeNull();
    expect(priceConfigFrom({ PRICE_STORE: '0' }).store).toBe(false);
    expect(priceConfigFrom({ PRICE_DB: ':memory:' }).db).toBe(':memory:');
  });
});
