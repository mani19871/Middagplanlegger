// SYNTETISKE testdata for Kassalapp-priser. Alle navn, strekkoder, id-er og beløp er oppdiktet og har formen fra
// formprøven 2026-12-15 (phase0/kassalapp-priser.md), ikke innholdet. Ikke ekte produktdata.
import type { PriceMap } from './mapping';

/** Én oppføring slik `GET /api/v1/products` gir den (bare feltene vi bruker, pluss noen vi skal se bort fra). */
export function rawListing(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 900001, name: 'SYNTETISK Spagetti 500g', brand: 'Synt', vendor: 'Synt AS', ean: '0000000000017',
    url: 'syntetisk:vare', image: 'syntetisk:bilde', description: 'Syntetisk beskrivelse', ingredients: 'hvete',
    is_medicine: false, current_price: 21.9, current_unit_price: 43.8, weight: 500, weight_unit: 'g',
    store: { name: 'Meny', code: 'MENY_NO', url: 'syntetisk:kjede', logo: 'syntetisk:logo' },
    // Nyeste først, som i Kassalapp. Datoen på første element er siste kontroll av prisen.
    price_history: [{ price: 21.9, date: '2026-12-14T07:12:00.000000Z' }, { price: 22.9, date: '2026-12-13T07:10:00.000000Z' }],
    allergens: [{ code: 'gluten', display_name: 'Gluten', contains: 'YES' }], nutrition: [], labels: [],
    created_at: '2024-01-02T03:04:05.000000Z',
    // Endres også når navn eller bilde endres: skal aldri brukes som observasjonsdato.
    updated_at: '2026-12-15T05:00:00.000000Z',
    ...over,
  };
}

/** Svar fra søket, med eller uten flere sider. */
export const rawSearch = (rows: Record<string, unknown>[], next: string | null = null) => ({
  data: rows, links: { first: 'syntetisk:1', last: null, prev: null, next }, meta: { current_page: 1, per_page: 100 },
});

/** Liten mappingfil til tester: to katalogvarer, én godkjent strekkode, én avvist. */
export const testMap = (over: Partial<PriceMap> = {}): PriceMap => ({
  version: 1, description: 'SYNTETISK', by: 'test',
  entries: [
    { product: 'pasta500', search: 'spagetti', require: ['spagetti'], forbid: ['fullkorn'] },
    { product: 'kd400', search: 'kjøttdeig', require: ['kjøttdeig'], forbid: ['svin'] },
  ],
  godkjent: [{ ean: '0000000000017', product: 'pasta500', by: 'Redaktør', date: '2026-12-15' }],
  avvist: [{ ean: '0000000000099', note: 'syntetisk avvist' }],
  ...over,
});
