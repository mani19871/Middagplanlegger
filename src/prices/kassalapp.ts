// Normalisering av svar fra Kassalapp (kassal.app, ordinære kjedepriser). Ren og deterministisk: ingen klokke, ingen nett.
// Vilkår og formprøve: docs/kassalapp-vilkar.md og phase0/kassalapp-priser.md. Bare feltene vi trenger leses; bilder,
// beskrivelser, allergener og næring fra Kassalapp brukes aldri (Kassalapp eier ikke bilderettene, og allergener skal ikke
// brukes til allergivarsling; CLAUDE.md regel 4).
import { osloDate } from '../engine/oslo';
import type { Unit } from '../engine/types';

export const KASSALAPP_SOURCE = 'kassalapp';
/** Kilden slik den vises ved hver pris (kreditering er ikke et krav, men vi oppgir den alltid). */
export const KASSALAPP_CREDIT = 'Kassalapp (kassal.app)';

export interface ChainInfo { code: string; chain: string; label: string }
/**
 * Dagligvarekjedene vi tar med. `chain` er normalisert kjedenavn (som `normalizeChain` for Tjek). Coop er én kode for alle
 * formater hos Kassalapp. Engrosnett, netthandel utenom Oda og andre koder tas ikke med.
 */
export const KASSALAPP_CHAINS: ChainInfo[] = [
  { code: 'MENY_NO', chain: 'MENY', label: 'Meny' }, { code: 'SPAR_NO', chain: 'SPAR', label: 'Spar' },
  { code: 'JOKER_NO', chain: 'JOKER', label: 'Joker' }, { code: 'BUNNPRIS', chain: 'BUNNPRIS', label: 'Bunnpris' },
  { code: 'ODA_NO', chain: 'ODA', label: 'Oda (nettbutikk)' }, { code: 'KIWI', chain: 'KIWI', label: 'Kiwi' },
  { code: 'REMA_1000', chain: 'REMA 1000', label: 'Rema 1000' }, { code: 'COOP_NO', chain: 'COOP', label: 'Coop (alle formater)' },
];
export const chainFromCode = (code: string): ChainInfo | null => KASSALAPP_CHAINS.find((c) => c.code === code) ?? null;
export const chainInfo = (chain: string): ChainInfo | null => KASSALAPP_CHAINS.find((c) => c.chain === chain) ?? null;

/** Én oppføring (ett produkt i én kjede) slik vi bruker den. */
export interface KassalappListing {
  /** Kassalapps id for oppføringen (én per produkt og kjede). */
  id: string;
  ean: string | null;
  /** Kjedekoden hos Kassalapp, f.eks. MENY_NO. */
  code: string;
  name: string;
  /** Pris i øre fra nyeste prisregistrering, eller null (ukjent, aldri 0). */
  priceOre: number | null;
  /**
   * Norsk dato for nyeste prisregistrering (`price_history[0].date`): når Kassalapp sist kontrollerte prisen. Aldri
   * `updated_at` (endres også ved nytt navn eller bilde; Kassalapp sier selv at den ikke skal brukes), aldri vår lesetid.
   */
  observed: string | null;
  amount: number | null; unit: Unit | null;
  /** Reseptfritt legemiddel (`is_medicine`): lagres og vises aldri. */
  medicine: boolean;
}

const UNIT: Record<string, [Unit, number]> = { g: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000], stk: ['stk', 1] };
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === 'string' ? [...v.trim()].slice(0, max).join('') : '');

const NAME_UNIT: Record<string, [Unit, number]> = {
  g: ['g', 1], gr: ['g', 1], gram: ['g', 1], kg: ['g', 1000], ml: ['ml', 1], cl: ['ml', 10], dl: ['ml', 100], l: ['ml', 1000],
  ltr: ['ml', 1000], liter: ['ml', 1000], stk: ['stk', 1], pk: ['stk', 1],
};
/**
 * Pakningsstørrelse lest av produktnavnet (brukes bare når Kassalapp ikke har vekt): nøyaktig én størrelse med enhet,
 * f.eks. «1,5 kg», «1.75L», «3 dl», «12stk». Flerpakninger («4x53g»), flere størrelser og navn uten størrelse gir null,
 * så koblingen går til kontroll i stedet for å gjette.
 */
export function sizeFromName(name: string): { amount: number; unit: Unit } | null {
  const s = name.normalize('NFC').toLowerCase();
  if (/\d\s*[x×]\s*\d/.test(s)) return null;
  const re = /(?:^|[^\p{L}\p{N}.,])(\d+(?:[.,]\d+)?)\s*(kg|gram|gr|g|ml|cl|dl|liter|ltr|l|stk|pk)(?![\p{L}\p{N}])/gu;
  const hits = [...s.matchAll(re)];
  if (hits.length !== 1) return null;
  const n = Number(hits[0][1].replace(',', '.'));
  const u = NAME_UNIT[hits[0][2]];
  if (!u || !Number.isFinite(n) || n <= 0) return null;
  return { amount: Math.round(n * u[1] * 1000) / 1000, unit: u[0] };
}

/** Én rad fra `GET /api/v1/products`, eller null hvis den mangler id eller kjede (leverandørdata har `store: null`). */
export function parseListing(raw: unknown): KassalappListing | null {
  if (!isObj(raw)) return null;
  const id = typeof raw.id === 'number' && Number.isInteger(raw.id) && raw.id > 0 ? String(raw.id) : typeof raw.id === 'string' && /^\d{1,20}$/.test(raw.id) ? raw.id : null;
  const code = isObj(raw.store) ? str(raw.store.code, 30) : '';
  if (!id || !/^[A-Z0-9_]{2,30}$/.test(code)) return null;
  const ean = typeof raw.ean === 'string' && /^\d{8,14}$/.test(raw.ean) ? raw.ean : null;
  let priceOre: number | null = null;
  let observed: string | null = null;
  const first = Array.isArray(raw.price_history) ? raw.price_history[0] : undefined;
  if (isObj(first) && typeof first.price === 'number' && Number.isFinite(first.price) && first.price > 0 && first.price < 1_000_000 && typeof first.date === 'string') {
    const d = osloDate(first.date);
    if (d) { observed = d; priceOre = Math.round(first.price * 100); }
  }
  let amount: number | null = null;
  let unit: Unit | null = null;
  const u = typeof raw.weight_unit === 'string' ? UNIT[raw.weight_unit.trim().toLowerCase()] : undefined;
  if (u && typeof raw.weight === 'number' && Number.isFinite(raw.weight) && raw.weight > 0 && raw.weight < 1e6) {
    unit = u[0];
    amount = Math.round(raw.weight * u[1] * 1000) / 1000;
  }
  return { id, ean, code, name: str(raw.name, 200), priceOre, observed, amount, unit, medicine: raw.is_medicine === true };
}

/** Svaret fra søket: oppføringene vi kan bruke, og om det finnes flere sider (bare første side hentes). */
export function parseSearch(body: unknown): { listings: KassalappListing[]; more: boolean } {
  if (!isObj(body) || !Array.isArray(body.data)) return { listings: [], more: false };
  const listings = body.data.map(parseListing).filter((l): l is KassalappListing => l !== null);
  const more = isObj(body.links) && typeof body.links.next === 'string' && body.links.next.length > 0;
  return { listings, more };
}
