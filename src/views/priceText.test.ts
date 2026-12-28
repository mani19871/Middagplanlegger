import { describe, expect, it } from 'vitest';
import { norDate, priceCoverageText, priceStatusText, staleNote, priceScopeText } from './priceText';
import { storeScope } from './ListView';
import { priceAgeDays } from '../engine/prices';

describe('prisstatus i visningene (E7)', () => {
  it('estimat vises med dato; andre statuser uten', () => {
    expect(priceStatusText('estimat', '2026-10-01')).toBe('estimert pris, sist sett 01.10.2026');
    expect(priceStatusText('ordinær', '2026-11-20')).toBe('ordinær pris');
    expect(priceStatusText('tilbud', '2026-11-20')).toBe('tilbud');
    expect(priceStatusText('ukjent', null)).toBe('ukjent pris');
    expect(norDate('2026-11-17T08:00:00Z')).toBe('17.11.2026');
  });
  it('forklaringen vises bare for estimat som er eldre enn grensen', () => {
    expect(staleNote('estimat', '2026-10-01', '2026-11-23')).toContain('01.10.2026');
    expect(staleNote('estimat', '2026-11-20', '2026-11-23')).toBeNull(); // estimat fra kilden, ikke gammelt
    expect(staleNote('ordinær', '2026-10-01', '2026-11-23')).toBeNull();
  });
});

describe('alder i dager (ren kalenderregning)', () => {
  it('stemmer med kalenderen over månedsskifte, skuddår og årsskifte', () => {
    // Sammenligner med Date i testen (motoren selv bruker ingen Date).
    const ref = (a: string, b: string) => (Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000;
    for (const [a, b] of [['2026-11-08', '2026-11-23'], ['2024-02-28', '2024-03-01'], ['2023-02-28', '2023-03-01'], ['2025-12-20', '2026-01-03'], ['1999-12-31', '2000-03-01'], ['2026-11-23', '2026-11-20']]) {
      expect(priceAgeDays(a, b), `${a} → ${b}`).toBe(ref(a, b));
    }
    expect(priceAgeDays('2026-02-30', '2026-03-01')).toBeNull();
    // ISO-tid med sone regnes i norsk dato (kodegjennomgang M5): 23:59Z 17.11. er 00:59 18.11. norsk tid (før: 14, UTC-dato).
    expect(priceAgeDays('2026-11-17T23:59:00Z', '2026-12-01')).toBe(13);
    expect(priceAgeDays('2026-11-17T22:59:00Z', '2026-12-01')).toBe(14); // 23:59 17.11. norsk tid
  });
});

describe('priceCoverageText (Kassalapp)', () => {
  const C = (chain: string, label: string, fresh: number, estimat: number, selectable: boolean) =>
    ({ chain, label, mapped: 30, fresh, estimat, mangler: 30 - fresh - estimat, kandidatFersk: 0, kandidatGammel: 0, kunFeilPakning: 0, selectable });
  it('uten svar: ingen linjer; uten godkjente koblinger: én linje om at alt er ukjent', () => {
    expect(priceCoverageText([])).toEqual([]);
    expect(priceCoverageText([C('MENY', 'Meny', 0, 0, false), C('KIWI', 'Kiwi', 0, 0, false)])).toEqual([
      'Ingen varer er koblet til Kassalapp ennå (koblingene kontrolleres av en person). Alle kjeder har ukjent pris.',
    ]);
  });
  it('fersk kjede kan velges; gamle priser er estimat; aldri «dagens pris»', () => {
    const t = priceCoverageText([C('MENY', 'Meny', 25, 0, true), C('SPAR', 'Spar', 3, 0, false), C('REMA 1000', 'Rema 1000', 0, 12, false), C('COOP', 'Coop (alle formater)', 0, 0, false)]);
    expect(t).toEqual([
      'Meny: fersk pris for 25 av 30 varer, 5 ukjent (kan velges).',
      'Spar: fersk pris for bare 3 av 30 varer, ellers estimat eller ukjent (kan ikke velges).',
      'Rema 1000: bare gamle priser (estimat med dato) for 12 av 30 varer, ellers ukjent (kan ikke velges).',
      'Coop (alle formater): ingen pris (ukjent).',
    ]);
    expect(t.join(' ')).not.toMatch(/dagens pris/i);
  });
});

describe('priceScopeText (hva prisen gjelder for, regel 2)', () => {
  it('sier utsalg, region eller kjede, og at ukjent omfang er ukjent', () => {
    expect(priceScopeText('utsalg')).toBe('Prisen gjelder dette utsalget.');
    expect(priceScopeText('region')).toMatch(/regionen, ikke nødvendigvis akkurat din butikk/);
    expect(priceScopeText('kjede')).toMatch(/kjeden, ikke nødvendigvis akkurat din butikk/);
    expect(priceScopeText(null)).toMatch(/ikke kjent/);
  });
  it('omfanget kommer fra butikken; Kassalapp-priser gjelder alltid kjeden; ukjent butikk er ukjent', () => {
    expect(storeScope('demoA')).toBe('utsalg');
    expect(storeScope('demoB')).toBe('region');
    expect(storeScope('kassalapp:MENY')).toBe('kjede');
    expect(storeScope('finnes-ikke')).toBeNull();
    expect(storeScope(null)).toBeNull();
  });
});
