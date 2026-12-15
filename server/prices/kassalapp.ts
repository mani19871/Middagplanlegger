// HTTP-kilden mot Kassalapp: ett søk per kall, bare første side (høyst 100 rader), uten leverandørrader. Nøkkelen sendes
// bare i Authorization (KASSALAPP_TOKEN; i utviklingsmiljøet kan en proxy sette den) og står aldri i adresse, feil eller logg.
// Vilkår og kallgrenser: docs/kassalapp-vilkar.md.
import { parseSearch, type KassalappListing } from '../../src/prices/kassalapp';

export const KASSALAPP_API = 'https://kassal.app/api/v1';

/** Feil fra Kassalapp. Meldingen har bare statuskoden, aldri svartekst eller nøkkel. */
export class KassalappError extends Error {
  constructor(readonly status: number) { super(`Kassalapp svarte ${status}`); this.name = 'KassalappError'; }
}
/** 429 (kallgrense) eller 403 (ikke tillatt): runden stopper, og ingen nye kall før neste intervall. */
export class KassalappStopError extends KassalappError {
  constructor(status: number) { super(status); this.name = 'KassalappStopError'; }
}

export type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

export class KassalappSource {
  // Nøkkelen holdes i en privat lukning, så den ikke kommer med om objektet logges eller gjøres om til JSON.
  readonly #token: string | null;
  constructor(private readonly fetchFn: FetchFn, token?: string | null) { this.#token = token?.trim() || null; }

  async search(term: string): Promise<{ listings: KassalappListing[]; more: boolean }> {
    const t = term.trim();
    if ([...t].length < 3 || [...t].length > 60) throw new Error('ugyldig søkeord');
    const url = `${KASSALAPP_API}/products?search=${encodeURIComponent(t)}&size=100&exclude_without_ean=1`;
    const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': 'Middagsplanlegger/0.1' };
    if (this.#token) headers.Authorization = `Bearer ${this.#token}`;
    const res = await this.fetchFn(url, { headers });
    if (res.status === 429 || res.status === 403) { await res.body?.cancel(); throw new KassalappStopError(res.status); }
    if (!res.ok) { await res.body?.cancel(); throw new KassalappError(res.status); }
    let body: unknown;
    try { body = await res.json(); } catch { throw new KassalappError(res.status); }
    return parseSearch(body);
  }
}
