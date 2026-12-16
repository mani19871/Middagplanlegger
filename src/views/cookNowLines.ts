// «Lag nå»-linjer i handlelista (runde 2, V12): hver linje hører til en uke og krysses av for den uka, som basisvarer.
import { parseCookNowLine } from '../engine/cookNow';
import { checks, type ListLog } from '../sync/list';
import { isoDate, weekStart } from './dates';

/** Når hver manuell linje først ble lagt til (`at` på første `manuell`-hendelse med id-en). */
export function manualAddedAt(log: ListLog): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of log) {
    if (e.type !== 'manuell') continue;
    const cur = out.get(e.line.id);
    if (cur === undefined || e.at < cur) out.set(e.line.id, e.at);
  }
  return out;
}

/**
 * Uka en «Lag nå»-linje hører til: uka i id-en, eller for eldre linjer uten uke den uka appen viste da linja ble lagt til
 * (samme regel som `weekStart`: lørdag og søndag hører til neste uke). Null for andre linjer, eller uten kjent tidspunkt.
 */
export function cookNowLineWeek(id: string, addedAt: ReadonlyMap<string, string>): string | null {
  const p = parseCookNowLine(id);
  if (!p) return null;
  if (p.week) return p.week;
  const at = addedAt.get(id);
  if (!at) return null;
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? null : isoDate(weekStart(d));
}

/** Er linja krysset av i sin egen uke? */
export function cookNowLineChecked(log: ListLog, id: string, week: string): boolean {
  return (checks(log, week).get(id) ?? []).length > 0;
}
