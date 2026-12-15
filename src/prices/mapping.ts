// Kobling fra Kassalapp-oppføringer til katalogvarer (src/data/price-map.json). Ren og deterministisk.
// Regelen (som offer-rules.json): ingen automatisk godkjenning. Et ordtreff er bare et forslag til kontroll (`kandidat`).
// Bare en strekkode som en person har godkjent for katalogvaren (`godkjent`, med rolle og dato) gir pris, og bare når
// pakningen stemmer med katalogvaren. `avvist` vinner alltid.
import type { Catalog, Unit } from '../engine/types';
import { sizeFromName, type KassalappListing } from './kassalapp';

export interface PriceMapEntry {
  /** Katalogvare (produkt-id i src/data/catalog.ts). */
  product: string;
  /** Søkeord til Kassalapp (ett kall per runde). */
  search: string;
  /** Alle ordene må stå i navnet (som eget ord eller ordstart). */
  require: string[];
  /** Ingen av ordene kan stå i navnet. */
  forbid: string[];
  /** Avvik i pakningsstørrelse som godtas, i prosent (standard 0: nøyaktig katalogvarens størrelse og enhet). */
  tolerancePct?: number;
  note?: string;
}
export interface PriceMapApproval { ean: string; product: string; by: string; date: string; note?: string }
export interface PriceMapRejection { ean: string; product?: string; note?: string }
export interface PriceMap { version: 1; description: string; by?: string; entries: PriceMapEntry[]; godkjent: PriceMapApproval[]; avvist: PriceMapRejection[] }

export type MatchStatus = 'godkjent' | 'kandidat' | 'avvist';
export interface PriceMatch { product: string; status: MatchStatus; packOk: boolean }

type Cat = Pick<Catalog, 'products' | 'ingredients'>;
const norm = (s: string) => s.normalize('NFC').toLowerCase();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Ordet står som helt ord: sammensatte ord treffer ikke («spagetti» treffer ikke «spagettisaus», «kjøttdeig» ikke
 * «svinekjøttdeig»). `a|b` er alternativer (f.eks. entall og flertall).
 */
const hasWord = (name: string, w: string) =>
  w.split('|').map((x) => x.trim()).filter(Boolean).some((x) => new RegExp(`(^|[^\\p{L}\\p{N}])${esc(norm(x))}(?![\\p{L}\\p{N}])`, 'u').test(norm(name)));

/** Katalogvarens pakning (størrelse og enhet). */
function packOf(product: string, cat: Cat): { size: number; unit: Unit } | null {
  const p = cat.products.find((x) => x.id === product);
  const ing = p && cat.ingredients.find((i) => i.id === p.ingredient);
  return p && ing ? { size: p.size, unit: ing.unit } : null;
}

/**
 * Pakningen i oppføringen stemmer med katalogvaren (samme enhet, størrelse innenfor toleransen). Vekten fra Kassalapp går
 * foran; uten vekt leses størrelsen av navnet (`sizeFromName`), ellers er pakningen ukjent.
 */
export function packMatches(l: Pick<KassalappListing, 'amount' | 'unit' | 'name'>, product: string, cat: Cat, tolerancePct = 0): boolean {
  const pack = packOf(product, cat);
  const size = l.amount !== null && l.unit !== null ? { amount: l.amount, unit: l.unit } : sizeFromName(l.name);
  if (!pack || !size || size.unit !== pack.unit) return false;
  return Math.abs(size.amount - pack.size) <= pack.size * Math.max(0, tolerancePct) / 100 + 1e-9;
}

const wordsMatch = (name: string, e: PriceMapEntry) => e.require.length > 0 && e.require.every((w) => hasWord(name, w)) && !e.forbid.some((w) => hasWord(name, w));

/**
 * Hvilke katalogvarer oppføringen kan gjelde, og med hvilken status. Legemidler gir ingenting. Sortert på produkt-id.
 * - avvist: strekkoden er avvist for varen (eller for alle varer).
 * - godkjent: strekkoden er godkjent for varen av en person, og pakningen stemmer.
 * - kandidat: ordreglene passer, eller strekkoden er godkjent men pakningen stemmer ikke. Går til kontroll; gir aldri pris.
 */
export function matchListing(l: KassalappListing, map: PriceMap, cat: Cat): PriceMatch[] {
  if (l.medicine) return [];
  const out = new Map<string, PriceMatch>();
  const tol = (product: string) => map.entries.find((e) => e.product === product)?.tolerancePct ?? 0;
  const rejected = (product: string) => !!l.ean && map.avvist.some((r) => r.ean === l.ean && (!r.product || r.product === product));
  const consider = (product: string, approved: boolean) => {
    const packOk = packMatches(l, product, cat, tol(product));
    const status: MatchStatus = rejected(product) ? 'avvist' : approved && packOk ? 'godkjent' : 'kandidat';
    const prev = out.get(product);
    if (!prev || prev.status === 'kandidat') out.set(product, { product, status, packOk });
  };
  for (const e of map.entries) if (wordsMatch(l.name, e)) consider(e.product, false);
  if (l.ean) for (const g of map.godkjent) if (g.ean === l.ean) consider(g.product, true);
  return [...out.values()].sort((a, b) => a.product.localeCompare(b.product));
}

/** Katalogvarene mappingfilen dekker (oppføringer og godkjenninger), sortert. */
export const mappedProducts = (map: PriceMap) => [...new Set([...map.entries.map((e) => e.product), ...map.godkjent.map((g) => g.product)])].sort();

/** Feil i mappingfilen (tom liste = gyldig). Brukes av testene og ved oppstart av serveren. */
export function priceMapProblems(map: PriceMap, cat: Cat): string[] {
  const p: string[] = [];
  const known = new Set(cat.products.map((x) => x.id));
  const seen = new Set<string>();
  if (map.version !== 1) p.push('versjon må være 1');
  for (const e of map.entries) {
    if (!known.has(e.product)) p.push(`ukjent katalogvare: ${e.product}`);
    if (seen.has(e.product)) p.push(`${e.product} står flere ganger`);
    seen.add(e.product);
    if (typeof e.search !== 'string' || [...e.search.trim()].length < 3 || [...e.search].length > 60) p.push(`${e.product}: søkeordet må ha 3–60 tegn`);
    if (!Array.isArray(e.require) || e.require.length === 0) p.push(`${e.product}: minst ett påkrevd ord`);
    if (!Array.isArray(e.forbid)) p.push(`${e.product}: forbudte ord må være en liste`);
    if (e.tolerancePct !== undefined && !(e.tolerancePct >= 0 && e.tolerancePct <= 20)) p.push(`${e.product}: toleranse må være 0–20 %`);
  }
  for (const g of map.godkjent) {
    if (!/^\d{8,14}$/.test(g.ean)) p.push(`godkjenning med ugyldig strekkode: ${g.ean}`);
    if (!known.has(g.product)) p.push(`godkjenning for ukjent katalogvare: ${g.product}`);
    if (!g.by || !g.by.trim()) p.push(`godkjenning av ${g.ean} mangler rolle`);
    else if (/\bKI\b|claude|automatisk/i.test(g.by)) p.push(`godkjenning av ${g.ean} er satt av KI; bare en person kan godkjenne`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.date ?? '')) p.push(`godkjenning av ${g.ean} mangler dato`);
  }
  for (const r of map.avvist) {
    if (!/^\d{8,14}$/.test(r.ean)) p.push(`avvisning med ugyldig strekkode: ${r.ean}`);
    if (r.product && !known.has(r.product)) p.push(`avvisning for ukjent katalogvare: ${r.product}`);
  }
  return p;
}
