// Innstillinger for ordinære priser fra Kassalapp, lest fra miljøvariabler (docs/synk.md, «Ordinære priser fra Kassalapp»).
// Henting er AV til KASSALAPP_FETCH=1 er satt: om piloten skal bruke Kassalapp, er eierens avgjørelse (docs/kassalapp-vilkar.md).
// Ugyldige verdier gir standard og en advarsel (uten verdien), aldri «av» eller «uendelig» ved en skrivefeil.
import { join } from 'node:path';

export interface PriceConfig {
  /** KASSALAPP_FETCH=1 slår på henting. Alt annet: ingen kall til Kassalapp. */ fetch: boolean;
  /** PRICE_STORE=0 slår av lagringen (og endepunktet svarer «av»). */ store: boolean;
  /** PRICE_DB: egen databasefil (standard $DATA_DIR/priser.sqlite). Aldri synk-databasen eller tilbudsfila. */ db: string;
  /** PRICE_REFRESH_HOURS: timer mellom runder (standard 24, minst 6, høyst 168). */ refreshMs: number;
  /** PRICE_RETENTION_DAYS: rader vi ikke har fått fra Kassalapp på så mange dager, slettes (standard 30, 0 = aldri). */ retentionDays: number;
  /** PRICE_MAX_CALLS_PER_DAY: kallbudsjett mot Kassalapp per norsk døgn (standard 60, 1–1000). */ maxCallsPerDay: number;
  /** KASSALAPP_TOKEN: API-nøkkel. Logges, lagres og sendes aldri andre steder enn i Authorization mot kassal.app. */ token: string | null;
}
export const PRICE_DEFAULTS = { refreshHours: 24, retentionDays: 30, maxCallsPerDay: 60 };

function num(env: Record<string, string | undefined>, name: string, def: number, min: number, max: number, warn: (m: string) => void): number {
  const v = env[name];
  if (v === undefined || v.trim() === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) { warn(`${name} er ugyldig; bruker ${def}.`); return def; }
  return n;
}

export function priceConfigFrom(env: Record<string, string | undefined>, warn: (m: string) => void = console.warn): PriceConfig {
  const dataDir = env.DATA_DIR ?? join(process.cwd(), 'data');
  return {
    fetch: env.KASSALAPP_FETCH === '1',
    store: env.PRICE_STORE !== '0',
    db: env.PRICE_DB ?? join(dataDir, 'priser.sqlite'),
    refreshMs: num(env, 'PRICE_REFRESH_HOURS', PRICE_DEFAULTS.refreshHours, 6, 168, warn) * 3_600_000,
    retentionDays: Math.floor(num(env, 'PRICE_RETENTION_DAYS', PRICE_DEFAULTS.retentionDays, 0, 3650, warn)),
    maxCallsPerDay: Math.floor(num(env, 'PRICE_MAX_CALLS_PER_DAY', PRICE_DEFAULTS.maxCallsPerDay, 1, 1000, warn)),
    token: env.KASSALAPP_TOKEN?.trim() || null,
  };
}
