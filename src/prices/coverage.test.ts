// Dekningsrapport per kjede (src/prices/coverage.ts): fersk pris, estimat eller mangler per katalogvare. Fast referansedato.
import { describe, expect, it } from 'vitest';
import { priceCoverage, type CoverageRow } from './coverage';

const R = (product: string, chain: string, observed: string, status: CoverageRow['status'] = 'godkjent', packOk = true): CoverageRow => ({ product, chain, observed, status, packOk });

describe('priceCoverage', () => {
  const mapped = ['pasta500', 'kd400', 'melk1'];
  const ref = '2026-12-15';
  it('fersk = godkjent pris høyst 14 dager før referansedatoen; estimat = bare eldre; mangler = ingen godkjent', () => {
    const c = priceCoverage([
      R('pasta500', 'MENY', '2026-12-14'), R('kd400', 'MENY', '2026-12-01'), // 14 dager: fortsatt fersk
      R('pasta500', 'REMA 1000', '2024-05-05'), R('kd400', 'REMA 1000', '2026-11-30'), // 15 dager: estimat
    ], mapped, ref);
    const meny = c.find((x) => x.chain === 'MENY')!;
    const rema = c.find((x) => x.chain === 'REMA 1000')!;
    expect([meny.fresh, meny.estimat, meny.mangler]).toEqual([2, 0, 1]);
    expect([rema.fresh, rema.estimat, rema.mangler]).toEqual([0, 2, 1]);
    expect(c.find((x) => x.chain === 'KIWI')).toMatchObject({ fresh: 0, estimat: 0, mangler: 3 });
  });
  it('en fersk og en gammel godkjent pris for samme vare teller som fersk én gang', () => {
    const c = priceCoverage([R('pasta500', 'SPAR', '2026-12-15'), R('pasta500', 'SPAR', '2025-01-01')], mapped, ref);
    expect(c.find((x) => x.chain === 'SPAR')).toMatchObject({ fresh: 1, estimat: 0, mangler: 2 });
  });
  it('kandidater (ikke godkjent) teller aldri som pris, bare som «venter kontroll», og pakning skilles ut', () => {
    const c = priceCoverage([
      R('pasta500', 'ODA', '2026-12-15', 'kandidat'), R('kd400', 'ODA', '2025-01-01', 'kandidat'),
      R('melk1', 'ODA', '2026-12-15', 'kandidat', false), R('melk1', 'JOKER', '2026-12-15', 'avvist'),
    ], mapped, ref);
    expect(c.find((x) => x.chain === 'ODA')).toMatchObject({ fresh: 0, estimat: 0, mangler: 3, kandidatFersk: 1, kandidatGammel: 1, kunFeilPakning: 1 });
    expect(c.find((x) => x.chain === 'JOKER')).toMatchObject({ mangler: 3, kandidatFersk: 0, kunFeilPakning: 0 });
  });
  it('varer utenfor mappingfilen og ukjente kjeder telles ikke', () => {
    const c = priceCoverage([R('egg12', 'MENY', '2026-12-15'), R('pasta500', 'ENGROS', '2026-12-15')], mapped, ref);
    expect(c.every((x) => x.fresh === 0)).toBe(true);
    expect(c.map((x) => x.chain)).not.toContain('ENGROS');
  });
  it('samme inndata gir samme rapport uansett rekkefølge (deterministisk)', () => {
    const rows = [R('pasta500', 'MENY', '2026-12-14'), R('kd400', 'MENY', '2020-01-01'), R('melk1', 'MENY', '2026-12-10', 'kandidat')];
    expect(priceCoverage([...rows].reverse(), mapped, ref)).toEqual(priceCoverage(rows, mapped, ref));
  });
});
