// HTTP-kilden mot Kassalapp (server/prices/kassalapp.ts). Ingen ekte kall: fetch er falsk. SYNTETISKE data.
import { describe, expect, it } from 'vitest';
import { rawListing, rawSearch } from '../../src/prices/fixtures';
import { KassalappError, KassalappSource, KassalappStopError } from './kassalapp';

const TOKEN = 'SYNTETISK-NØKKEL-SKAL-ALDRI-VISES';
function fake(status = 200, body: unknown = rawSearch([rawListing()])) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, headers: { ...(init?.headers as Record<string, string>) } });
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  };
  return { f, calls };
}

describe('KassalappSource', () => {
  it('ett søk: fast adresse, søkeordet kodet, 100 per side, uten leverandørrader; nøkkel bare i Authorization', async () => {
    const { f, calls } = fake();
    const r = await new KassalappSource(f, TOKEN).search('hakkede tomater & co');
    expect(r.listings.map((l) => l.id)).toEqual(['900001']);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://kassal.app/api/v1/products?search=hakkede%20tomater%20%26%20co&size=100&exclude_without_ean=1');
    expect(calls[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0].url).not.toContain(TOKEN);
  });
  it('uten nøkkel sendes ingen Authorization (proxyen eller ingen); aldri en tom «Bearer »', async () => {
    const { f, calls } = fake();
    await new KassalappSource(f).search('melk');
    expect(calls[0].headers.Authorization).toBeUndefined();
  });
  it('429 og 403 gir stoppfeil (ingen nye kall i runden); andre feil gir vanlig feil; ingen av dem har nøkkelen i seg', async () => {
    for (const [status, Cls] of [[429, KassalappStopError], [403, KassalappStopError], [401, KassalappError], [500, KassalappError]] as const) {
      const { f } = fake(status, { error: `noe med ${TOKEN}` });
      const e = await new KassalappSource(f, TOKEN).search('melk').catch((x: unknown) => x);
      expect(e).toBeInstanceOf(Cls);
      expect(String((e as Error).message)).not.toContain(TOKEN);
      expect(JSON.stringify(e)).not.toContain(TOKEN);
      expect((e as KassalappError).status).toBe(status);
    }
  });
  it('for korte eller for lange søkeord sendes ikke', async () => {
    const { f, calls } = fake();
    await expect(new KassalappSource(f).search('ab')).rejects.toThrow();
    await expect(new KassalappSource(f).search('x'.repeat(61))).rejects.toThrow();
    expect(calls).toHaveLength(0);
  });
  it('ugyldig JSON gir feil uten innhold i meldingen', async () => {
    const f = async () => new Response('<html>ikke json</html>', { status: 200 });
    const e = await new KassalappSource(f).search('melk').catch((x: unknown) => x);
    expect(e).toBeInstanceOf(KassalappError);
    expect(String((e as Error).message)).not.toContain('html');
  });
});
