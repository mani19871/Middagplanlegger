// Lagring av ordinære kjedepriser fra Kassalapp (kassal.app). Skilt fra synk-lagringen (server/storage/) og fra
// tilbudslageret (server/offers/): egen fil (PRICE_DB), egen tabell, ingen husstand, ingen enhet, ingen persondata.
// Vilkår: lagring er tillatt på begge nivåer; hvor lenge er ikke dokumentert (docs/kassalapp-vilkar.md), så
// oppbevaringstiden er kort og konfigurerbar (PRICE_RETENTION_DAYS).
import type { Unit } from '../../src/engine/types';
import type { KassalappListing } from '../../src/prices/kassalapp';

/** Én oppføring (ett produkt i én kjede) slik Kassalapp sist viste den. Nøkkel (kilde, id). */
export interface PriceObservation {
  source: string; id: string; ean: string | null;
  /** Normalisert kjedenavn, f.eks. «MENY» (src/prices/kassalapp.ts). Kjedepris, ikke per utsalg. */
  chain: string;
  /** Kassalapps kjedekode, f.eks. MENY_NO. */
  code: string;
  /** Produktnavnet hos Kassalapp (til kontroll av koblinger). Sendes aldri til appen. */
  name: string;
  priceOre: number;
  amount: number | null; unit: Unit | null;
  /** Norsk dato Kassalapp sist kontrollerte prisen (nyeste prisregistrering). Aldri vår lesetid. */
  observed: string;
  /** Første dato Kassalapp viste denne prisen (dette innholdet). */
  firstObserved: string;
  /** Sist vi fikk raden fra Kassalapp (ISO). Bare til oppbevaring; aldri en prisobservasjon. */
  received: string;
}

export interface PriceRecordResult { inserted: number; updated: number; seen: number; skipped: number }

export const PRICE_LIMITS = {
  id: 20, name: 200, code: 30,
  /** Høyst så mange rader totalt (vern mot full disk). */ maxRows: 50_000,
  /** Høyst så mange oppføringer per `record`-kall. */ perRecord: 5000,
};

export interface PriceStore {
  /**
   * Lagrer oppføringene idempotent på (kilde, id). Samme innhold: observasjonsdatoen flyttes fram. Nytt innhold (ny pris,
   * navn, pakning): raden får det og ny første observasjon. En eldre observasjon overskriver aldri en nyere. Legemidler,
   * ukjente kjeder og rader uten pris eller dato lagres ikke.
   */
  record(listings: KassalappListing[], receivedAt: string): Promise<PriceRecordResult>;
  /** Alle rader (høyst `limit`), sortert på (kilde, id). */
  all(limit: number): Promise<PriceObservation[]>;
  /** Oppbevaring: sletter rader vi ikke har fått fra Kassalapp siden `before` (ISO). Høyst `limit`. Returnerer antall. */
  deleteNotReceivedSince(before: string, limit: number): Promise<number>;
  lastFetch(): Promise<string | null>;
  setLastFetch(at: string): Promise<void>;
  counts(): Promise<{ observations: number; chains: number }>;
  ping(): Promise<void>;
  close(): Promise<void>;
}
