import { copyFor, formatDay, formatMoney, type Copy, type Locale } from "../i18n/index.js";
import { lineName, pickName, priceBasis, stateLabel, statusLabel } from "../orders/labels.js";
import type { AlertToggles, Order } from "../orders/model.js";
import { vatOf, type OrderSummary } from "../orders/summary.js";
import { productUrl } from "../store/regions.js";
import type { Changes, ItemChange } from "./changes.js";

export interface Alert {
  title: string;
  body: string;
}

const TOGGLE_OF: Record<ItemChange["kind"], keyof AlertToggles> = {
  available: "items",
  gone: "items",
  unlisted: "items",
  preorder: "items",
  restock: "restock",
  passed: "restock",
  price: "price",
};

export function alertFor(order: Order, summary: OrderSummary, changes: Changes, locale: Locale): Alert | null {
  const items = withoutRepeats(changes.items.filter(({ kind }) => order.alerts[TOGGLE_OF[kind]]));
  const ready = order.alerts.ready ? changes.ready : null;
  if (ready === null && items.length === 0) return null;
  const copy = copyFor(locale);
  const taxRate = order.vat ? summary.taxRate : null;
  const amount = (net: number) => formatMoney(taxRate === null ? net : net + vatOf(net, taxRate), summary.currency, locale);
  const basis = priceBasis(order.store, taxRate !== null, copy);
  const lines = items.map((change) => changeText(change, order, copy, locale, amount));
  const total = amount(summary.totals.net);
  const totals = items.some(({ kind }) => kind === "price")
    ? [copy.alerts.totalMoved(amount(changes.previousNet), total, basis)]
    : ready === true
      ? [copy.alerts.total(total, basis)]
      : [];
  return { title: titleOf(order, summary, ready, items, copy), body: [...lines, ...totals].join("\n") || statusLines(summary, copy, locale) };
}

function withoutRepeats(items: ItemChange[]): ItemChange[] {
  const gone = new Set(items.flatMap((change) => (change.kind === "gone" ? [change.line.itemId] : [])));
  return items.filter((change) => change.kind !== "restock" || !gone.has(change.line.itemId));
}

function titleOf(order: Order, summary: OrderSummary, ready: boolean | null, items: ItemChange[], copy: Copy): string {
  if (ready !== null) return ready ? copy.alerts.ready(order.name) : copy.alerts.notReady(order.name);
  if (items.every(({ kind }) => kind === "price")) return copy.alerts.priceChange(order.name);
  return copy.alerts.progress(order.name, summary.available, summary.lines.length);
}

function statusLines(summary: OrderSummary, copy: Copy, locale: Locale): string {
  return summary.lines
    .filter(({ optional, availability }) => !optional && availability !== "available")
    .map((line) => `${lineName(line)}: ${stateLabel(line, copy, locale) ?? ""}`)
    .join("\n");
}

function changeText(change: ItemChange, order: Order, copy: Copy, locale: Locale, amount: (net: number) => string): string {
  const { line } = change;
  const name = lineName(line);
  const day = (date: string) => formatDay(date, locale);
  const withLink = (text: string) =>
    line.pick.entry === null ? text : `${text}\n${productUrl(order.store, line.pick.entry.productSlug, line.pick.entry.variantSlug)}`;
  switch (change.kind) {
    case "available":
      return withLink(copy.alerts.available([name, statusLabel(line, copy)].filter(Boolean).join(", ")));
    case "preorder":
      return withLink(copy.alerts.preorder(name));
    case "gone":
      return copy.alerts.gone(name, stateLabel(line, copy, locale) ?? "");
    case "unlisted":
      return copy.alerts.unlisted(name);
    case "restock":
      return restockText(name, change.from, change.to, copy, day);
    case "passed":
      return copy.alerts.restockPassed(name, day(change.on));
    case "price":
      return copy.alerts.price(pickName(line.pick), amount(change.from), amount(change.to));
  }
}

function restockText(name: string, from: string | null, to: string | null, copy: Copy, day: (date: string) => string): string {
  if (to === null) return copy.alerts.restockDropped(name, day(from ?? ""));
  return from === null ? copy.alerts.restockSet(name, day(to)) : copy.alerts.restockMoved(name, day(from), day(to));
}
