import { copyFor, formatDay, formatMoney, type Copy, type Locale } from "../i18n/index.js";
import { choiceName, countedName, lineName, priceBasis, stateLabel, statusLabel } from "../orders/labels.js";
import type { AlertToggles, Order } from "../orders/model.js";
import { amountOf, vatOf, type OrderSummary, type PricedChoice } from "../orders/summary.js";
import { productUrl } from "../store/regions.js";
import { isPreorderOpen } from "../store/status.js";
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
  switched: "price",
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
  const totals = items.some(isAboutPrice)
    ? [copy.alerts.totalMoved(amount(changes.previousNet), total, basis)]
    : ready === true
      ? [copy.alerts.total(total, basis)]
      : [];
  return { title: titleOf(order, summary, ready, items, copy), body: [...lines, ...totals].join("\n") || statusLines(summary, copy, locale) };
}

export function summaryAlert(order: Order, summary: OrderSummary, locale: Locale): Alert {
  const copy = copyFor(locale);
  const isGross = order.vat && summary.taxRate !== null;
  const total = copy.alerts.total(formatMoney(amountOf(summary, isGross), summary.currency, locale), priceBasis(order.store, isGross, copy));
  const title = summary.ready === true ? readyTitle(order, summary, copy) : progressTitle(order, summary, copy);
  return { title, body: [statusLines(summary, copy, locale), total].filter(Boolean).join("\n") };
}

function isAboutPrice({ kind }: ItemChange): boolean {
  return TOGGLE_OF[kind] === "price";
}

function withoutRepeats(items: ItemChange[]): ItemChange[] {
  const gone = new Set(items.flatMap((change) => (change.kind === "gone" ? [change.line.itemId] : [])));
  return items.filter((change) => change.kind !== "restock" || !gone.has(change.line.itemId));
}

function titleOf(order: Order, summary: OrderSummary, ready: boolean | null, items: ItemChange[], copy: Copy): string {
  if (ready === false) return copy.alerts.notReady(order.name);
  if (ready === true) return readyTitle(order, summary, copy);
  if (items.every(isAboutPrice)) return copy.alerts.priceChange(order.name);
  return progressTitle(order, summary, copy);
}

function readyTitle({ name }: Order, { available, lines }: OrderSummary, copy: Copy): string {
  return available === lines.length ? copy.alerts.ready(name) : copy.alerts.readyWithout(name, available, lines.length);
}

function progressTitle({ name }: Order, { available, lines }: OrderSummary, copy: Copy): string {
  return copy.alerts.progress(name, available, lines.length);
}

function statusLines(summary: OrderSummary, copy: Copy, locale: Locale): string {
  return summary.lines
    .filter(({ optional, availability }) => !optional && availability !== "available")
    .map((line) => `${lineName(line)}: ${stateLabel(line.pick, copy, locale) ?? ""}`)
    .join("\n");
}

function choiceIn({ kind, line }: ItemChange): PricedChoice {
  if (kind === "restock" || kind === "passed") return line.returning ?? line.pick;
  return (kind === "preorder" && line.choices.find(({ entry }) => entry !== null && isPreorderOpen(entry.status))) || line.pick;
}

function changeText(change: ItemChange, order: Order, copy: Copy, locale: Locale, amount: (net: number) => string): string {
  const choice = choiceIn(change);
  const { entry } = choice;
  const name = choice.pieces === 1 ? choiceName(choice) : countedName(choice);
  const day = (date: string) => formatDay(date, locale);
  const withLink = (text: string) =>
    entry === null ? text : `${text}\n${productUrl(entry)}`;
  switch (change.kind) {
    case "available":
      return withLink(copy.alerts.available([name, statusLabel(choice, copy)].filter(Boolean).join(", ")));
    case "preorder":
      return withLink(copy.alerts.preorder(name));
    case "gone":
      return copy.alerts.gone(name, stateLabel(choice, copy, locale) ?? "");
    case "unlisted":
      return copy.alerts.unlisted(name);
    case "restock":
      return restockText(name, change.from, change.to, copy, day);
    case "passed":
      return copy.alerts.restockPassed(name, day(change.on));
    case "price":
      return copy.alerts.price(choiceName(choice), amount(change.from), amount(change.to));
    case "switched":
      return copy.alerts.switched(countedName(choice), countedName(change.replaced), amount(change.from), amount(change.to));
  }
}

function restockText(name: string, from: string | null, to: string | null, copy: Copy, day: (date: string) => string): string {
  if (to === null) return copy.alerts.restockDropped(name, day(from ?? ""));
  return from === null ? copy.alerts.restockSet(name, day(to)) : copy.alerts.restockMoved(name, day(from), day(to));
}
