// Egen pris: skriv inn ordinær hyllepris per pakke i detaljen til en handlelinje, også når prisen er ukjent. Reglene
// ligger i engine/ownPrices.ts. Prisene er delt husstandsdata (innstillingsdokumentet) og flettes per produkt og butikk.
import { useState } from 'react';
import { stamp, type AppState } from '../store';
import { osloDate } from '../engine/oslo';
import { allergenCheck } from '../engine/substitution';
import { num } from '../engine/format';
import { OWN_PRICE_LIMITS, ownPriceKey, parseOwnPrice, removeOwnPrice, setOwnPrice } from '../engine/ownPrices';
import { isStale, MAX_PRICE_AGE_DAYS } from '../engine/prices';
import type { BasketLine, OwnPrice, Product } from '../engine/types';
import { norDate } from './priceText';
import { focusAfterRender } from './focus';

type Update = (f: (s: AppState) => AppState) => void;
/** Kroner og øre: en hyllepris vises nøyaktig, ikke avrundet som en sum. */
export const krExact = (ore: number) => `${ore % 100 === 0 ? num(ore / 100, 0) : (ore / 100).toLocaleString('nb-NO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} kr`;
const save = (update: Update, f: (cur: OwnPrice[] | undefined) => OwnPrice[] | undefined) =>
  update((s) => ({ ...s, settings: { ...s.settings, ownPrices: f(s.settings.ownPrices) } }));

interface CardProps {
  line: BasketLine; state: AppState; update: Update; products: Product[]; storeIds: string[]; storeName: (id: string) => string;
  /** Lista er godkjent: en ny pris vises som avvik til brukeren tar den inn. */
  approved: boolean;
}
export function OwnPriceCard({ line, state, update, products, storeIds, storeName, approved }: CardProps) {
  const packs = products.filter((p) => p.ingredient === line.ingredient && p.size > 0 && allergenCheck(p, state.settings.avoid) === 'ok');
  const stores = [...new Set([...(line.storeId ? [line.storeId] : []), ...storeIds])];
  const [product, setProduct] = useState(line.productId ?? packs[0]?.id ?? '');
  const [store, setStore] = useState(stores[0] ?? '');
  const [raw, setRaw] = useState('');
  const [msg, setMsg] = useState('');
  const own = state.settings.ownPrices ?? [];
  const key = ownPriceKey({ product, store });
  const current = own.find((p) => ownPriceKey(p) === key);
  if (packs.length === 0 || stores.length === 0) {
    return <p className="fine">Egen pris kan ikke legges inn: ingen pakning av varen kan brukes med innstillingene deres.</p>;
  }
  const packName = packs.find((p) => p.id === product)?.name ?? line.name;
  const submit = () => {
    const ore = parseOwnPrice(raw);
    if (ore === null) { setMsg('Skriv prisen for én pakke i kroner, for eksempel 32,90.'); return; }
    if (!current && own.length >= OWN_PRICE_LIMITS.count) { setMsg(`Dere har ${OWN_PRICE_LIMITS.count} egne priser, som er det meste. Fjern noen nederst i handlelista først.`); return; }
    const at = stamp().at;
    save(update, (cur) => setOwnPrice(cur, { product, store, ore, observed: osloDate(at) ?? at.slice(0, 10) }));
    setRaw('');
    setMsg(`Lagret: ${packName} til ${krExact(ore)}.${approved ? ' Lista er godkjent, så se varselet om nye priser i handlelista.' : ''}`);
  };
  return (
    <form className="card" aria-labelledby="egen-pris" noValidate onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h2 id="egen-pris">Så du en annen pris?</h2>
      <p className="fine">Skriv den vanlige hylleprisen for én pakke, ikke tilbuds- eller medlemspris. Den brukes i stedet for prisen vi har.</p>
      {packs.length > 1 && (
        <label className="ownfield"><span>Pakke</span>
          <select value={product} onChange={(e) => { setProduct(e.target.value); setMsg(''); }}>{packs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}
      {stores.length > 1 && (
        <label className="ownfield"><span>Butikk</span>
          <select value={store} onChange={(e) => { setStore(e.target.value); setMsg(''); }}>{stores.map((s) => <option key={s} value={s}>{storeName(s)}</option>)}</select></label>)}
      {packs.length === 1 && <p className="fine">Pakke: {packName}</p>}
      {stores.length === 1 && <p className="fine">Butikk: {storeName(store)}</p>}
      <label className="ownfield"><span>Pris i kroner</span>
        <input id="egen-pris-felt" inputMode="decimal" autoComplete="off" placeholder="32,90" value={raw} aria-describedby="egen-pris-svar" onChange={(e) => setRaw(e.target.value)} /></label>
      <button className="ghost" type="submit">Lagre egen pris</button>
      <p id="egen-pris-svar" className="fine" role="status">{msg}</p>
      {current && (
        <div className="drow"><span>Egen pris nå: {krExact(current.ore)}, skrevet inn {norDate(current.observed)}</span>
          <button type="button" className="ghost sm" aria-label={`Fjern egen pris på ${packName}`}
            onClick={() => { save(update, (cur) => removeOwnPrice(cur, key)); setMsg('Egen pris er fjernet.'); focusAfterRender('egen-pris-felt'); }}>Fjern</button></div>)}
    </form>
  );
}

interface ListProps { state: AppState; update: Update; products: Product[]; storeName: (id: string) => string; shopDay: string }
/** Alle egne priser, også for varer som ikke er på lista denne uka. */
export function OwnPriceList({ state, update, products, storeName, shopDay }: ListProps) {
  const own = state.settings.ownPrices ?? [];
  if (own.length === 0) return null;
  return (
    <details className="card">
      <summary id="egne-priser">Egne priser ({own.length})</summary>
      <p className="fine">Priser dere har skrevet inn. Etter {MAX_PRICE_AGE_DAYS} dager brukes de bare som estimat.</p>
      <ul className="plainlist">
        {own.map((p) => {
          const name = products.find((x) => x.id === p.product)?.name ?? p.product;
          return (
            <li key={ownPriceKey(p)} className="ownrow">
              <span><b>{name}</b><small className="sub">{krExact(p.ore)} · {storeName(p.store)} · {norDate(p.observed)}{isStale(p.observed, shopDay) ? ' · bare estimat' : ''}</small></span>
              <button className="ghost sm" aria-label={`Fjern egen pris på ${name}, ${storeName(p.store)}`}
                onClick={() => { save(update, (cur) => removeOwnPrice(cur, ownPriceKey(p))); focusAfterRender('egne-priser', 'liste-tittel'); }}>Fjern</button>
            </li>);
        })}
      </ul>
    </details>
  );
}
