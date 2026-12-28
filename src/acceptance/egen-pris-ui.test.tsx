// Egen pris i handlelista: teksten viser hvor prisen kommer fra, og alle egne priser kan ses og fjernes.
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { catalog } from '../data/catalog';
import { alternatives, type Ctx } from '../engine/planner';
import { totalWithOffers } from '../engine/offerTotal';
import { withOwnPrices } from '../engine/ownPrices';
import type { OwnPrice } from '../engine/types';
import { initialState, type AppState } from '../store';
import ListView from '../views/ListView';
import { OwnPriceCard } from '../views/OwnPrice';
import { settings, SHOP_DAY, slot } from './util';

const html = (C: unknown, props: Record<string, unknown>) => renderToStaticMarkup(createElement(C as ComponentType<Record<string, unknown>>, props));
const text = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
const noop = () => {};
const own = (over: Partial<OwnPrice> = {}): OwnPrice => ({ product: 'pasta500', store: 'demoA', ore: 4290, observed: '2026-11-22', ...over });

function setup(ownPrices: OwnPrice[] | undefined, over: Parameters<typeof settings>[0] = {}) {
  const s = settings({ regularStoreId: 'demoA', storeIds: ['demoA'], ...over, ownPrices });
  const c: Ctx = { catalog: withOwnPrices(catalog, ownPrices, SHOP_DAY), settings: s, offers: [], shopDate: SHOP_DAY };
  const slots = [slot(0, 'bolognese')];
  const basket = alternatives(slots, c).regular;
  const state: AppState = { ...initialState, settings: s, slots, approved: true };
  const list = html(ListView, { state, update: noop, record: noop, week: SHOP_DAY, basket, offerTotal: totalWithOffers(basket, [], SHOP_DAY, s), approvedHints: 0, syncText: '', shopDay: SHOP_DAY });
  return { state, basket, list };
}
const card = (x: ReturnType<typeof setup>, ingredient = 'pasta', over: Record<string, unknown> = {}) => text(html(OwnPriceCard, {
  line: x.basket.lines.find((l) => l.ingredient === ingredient), state: x.state, update: noop, products: catalog.products, storeIds: ['demoA'], storeName: (id: string) => `Butikk ${id}`, approved: false, ...over,
}));

describe('egen pris i handlelista', () => {
  it('linja sier «egen pris» med dato, og prisen er med i summen', () => {
    const before = setup(undefined), after = setup([own()]);
    const li = [...after.list.matchAll(/<li[\s\S]*?<\/li>/g)].map((m) => text(m[0])).find((t) => /egen pris/.test(t))!;
    expect(li).toMatch(/43 kr · egen pris, 22\.11\.2026/);
    const cost = (x: typeof before) => x.basket.lines.find((l) => l.ingredient === 'pasta')!.costOre!;
    expect(cost(after)).toBe(4290);
    expect(after.basket.totalOre - before.basket.totalOre).toBe(cost(after) - cost(before));
  });
  it('oversikten viser alle egne priser med nøyaktig beløp, og sier fra når en er bare estimat', () => {
    expect(setup(undefined).list).not.toMatch(/Egne priser \(/);
    const t = text(setup([own(), own({ store: 'demoB', observed: '2026-11-01' })]).list);
    expect(t).toMatch(/Egne priser \(2\)/);
    expect(t).toMatch(/42,90 kr/);
    expect(t.match(/bare estimat/g)?.length).toBe(1);
  });
  it('skjemaet ber om vanlig hyllepris for én pakke, og viser og fjerner dagens egne pris', () => {
    expect(card(setup(undefined))).toMatch(/vanlige hylleprisen for én pakke, ikke tilbuds- eller medlemspris/);
    expect(card(setup(undefined))).not.toMatch(/Egen pris nå/);
    expect(card(setup([own()]))).toMatch(/Egen pris nå: 42,90 kr, skrevet inn 22\.11\.2026 Fjern/);
  });
  it('tilbyr ikke pris på en vare ingen pakning kan brukes for med allergifilteret', () => {
    const x = setup(undefined);
    x.state = { ...x.state, settings: { ...x.state.settings, avoid: ['gluten'] } };
    expect(card(x)).toMatch(/ingen pakning av varen kan brukes/);
  });
});
