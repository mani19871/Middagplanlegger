// Prisstatus i visningene: status og dato der prisen vises (regel 2: anslått, aldri løfte om sluttpris).
import { osloDate } from '../engine/oslo';
import { OWN_PRICE_SOURCE } from '../engine/ownPrices';
import { isStale, MAX_PRICE_AGE_DAYS } from '../engine/prices';
import type { PriceStatus, Store } from '../engine/types';
import type { ChainPriceStatus } from '../prices/client';

/** ÅÅÅÅ-MM-DD (eller ISO-tid) som «17.11.2026». Ukjent format vises som det er. */
export const norDate = (iso: string) => {
  const d = osloDate(iso); // ISO-tid med sone gir norsk dato (M5)
  return d ? `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : iso;
};

/** Kort status for en prislinje, med dato når prisen bare er et estimat: «estimert pris, sist sett 17.11.2026». Egen pris sier det. */
export function priceStatusText(status: PriceStatus, observed: string | null, source?: string | null): string {
  if (source === OWN_PRICE_SOURCE && status === 'ordinær') return `egen pris${observed ? `, ${norDate(observed)}` : ''}`;
  if (status === 'estimat') return `estimert pris${observed ? `, sist sett ${norDate(observed)}` : ''}`;
  return status === 'tilbud' ? 'tilbud' : status === 'ordinær' ? 'ordinær pris' : 'ukjent pris';
}

/** Hva prisen gjelder for (geografisk omfang, regel 2). Ukjent butikk: omfanget er ikke kjent. */
export function priceScopeText(scope: Store['scope'] | null): string {
  if (scope === 'utsalg') return 'Prisen gjelder dette utsalget.';
  if (scope === 'region') return 'Prisen gjelder regionen, ikke nødvendigvis akkurat din butikk.';
  if (scope === 'kjede') return 'Prisen gjelder kjeden, ikke nødvendigvis akkurat din butikk.';
  return 'Hvilke butikker prisen gjelder for, er ikke kjent.';
}

/** Forklaring når prisen er et estimat fordi observasjonen er for gammel (samme grense som motoren). */
export function staleNote(status: PriceStatus, observed: string | null, shopDay: string): string | null {
  if (status !== 'estimat' || !observed || !isStale(observed, shopDay)) return null;
  return `Siste observerte pris er fra ${norDate(observed)}, mer enn ${MAX_PRICE_AGE_DAYS} dager før handledagen. Den brukes bare som estimat og taper alltid mot en nyere pris.`;
}

/**
 * Dekning per kjede for kjedepriser fra Kassalapp, én linje per kjede (tom uten svar). Bare tellinger; sier aldri «dagens
 * pris». Kjeder uten fersk pris (i praksis Rema 1000, Coop og det meste av Kiwi) står som estimat eller ukjent.
 */
export function priceCoverageText(chains: ChainPriceStatus[]): string[] {
  const shown = chains.filter((c) => c.mapped > 0);
  if (!shown.length) return [];
  if (shown.every((c) => c.fresh === 0 && c.estimat === 0)) return ['Ingen varer er koblet til Kassalapp ennå (koblingene kontrolleres av en person). Alle kjeder har ukjent pris.'];
  return shown.map((c) => {
    const of = `av ${c.mapped} varer`;
    if (c.selectable) return `${c.label}: fersk pris for ${c.fresh} ${of}${c.mangler + c.estimat ? `, ${c.estimat ? `${c.estimat} bare estimat, ` : ''}${c.mangler} ukjent` : ''} (kan velges).`;
    if (c.fresh > 0) return `${c.label}: fersk pris for bare ${c.fresh} ${of}, ellers estimat eller ukjent (kan ikke velges).`;
    if (c.estimat > 0) return `${c.label}: bare gamle priser (estimat med dato) for ${c.estimat} ${of}, ellers ukjent (kan ikke velges).`;
    return `${c.label}: ingen pris (ukjent).`;
  });
}
