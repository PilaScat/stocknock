import { copyFor, formatDate, formatMoney, type Copy, type Locale } from "../i18n/index.js";
import { productUrl } from "../store/regions.js";
import type { CartLink } from "./carts.js";
import { countedName, lineName, priceBasis, stateLabel } from "./labels.js";
import type { Order } from "./model.js";
import { withVat, type Line, type OrderSummary } from "./summary.js";

export const SHARED_PRICES = ["none", "net", "gross", "both"] as const;
export type SharedPrices = (typeof SHARED_PRICES)[number];
export type Basis = "net" | "gross";

const BASES: Readonly<Record<SharedPrices, readonly Basis[]>> = { none: [], net: ["net"], gross: ["gross"], both: ["net", "gross"] };

export interface ShareOptions {
  prices: SharedPrices;
  cart: CartLink | null;
  locale: Locale;
  now: number;
  timeZone?: string;
}

export function sharedPricesFor(...summaries: OrderSummary[]): SharedPrices[] {
  return summaries.every(({ taxRate }) => taxRate !== null) ? [...SHARED_PRICES] : ["none", "net"];
}

export function pricesShown(wanted: SharedPrices, ...summaries: OrderSummary[]): SharedPrices {
  return sharedPricesFor(...summaries).includes(wanted) ? wanted : "net";
}

export function basesOf(prices: SharedPrices): readonly Basis[] {
  return BASES[prices];
}

export function defaultSharedPrices(order: Order, summary: OrderSummary): SharedPrices {
  return order.vat && summary.taxRate !== null ? "both" : "net";
}

export function shareMessage(order: Order, summary: OrderSummary, options: ShareOptions): string {
  const copy = copyFor(options.locale);
  const bases = basesOf(pricesShown(options.prices, summary));
  const amount = (net: number, basis: Basis) => formatMoney(withVat(net, basis === "gross" ? summary.taxRate : null), summary.currency, options.locale);
  const amounts = (net: number) => {
    const [first = "", second] = bases.map((basis) => amount(net, basis));
    return second === undefined ? first : copy.share.plusVat(first, second);
  };
  const lines = summary.lines.map((line) => lineText(line, copy, options.locale, bases.length === 0 ? null : amounts));
  const seenAt = Math.min(...summary.lines.map(({ pick }) => pick.entry?.seenAt ?? options.now), options.now);
  const day = formatDate(order.purchase?.at ?? seenAt, options.locale, options.timeZone);
  const ending =
    bases.length === 0
      ? [copy.share.datedAvailability(day)]
      : [
          ...bases.map((basis) => copy.share.total(amount(summary.totals.net, basis), priceBasis(order.store, basis === "gross", copy))),
          ...(summary.lines.some(({ optional }) => optional) ? [copy.share.optionalCounted] : []),
          ...(summary.totals.unpriced > 0 ? [copy.share.unpriced] : []),
          copy.share.dated(day),
        ];
  const cart = options.cart === null ? [] : [cartText(options.cart, copy)];
  return [copy.share.heading(order.name, copy.stores[order.store]), ...cart, ...lines, ending.join("\n")].join("\n\n");
}

function cartText({ url, left }: CartLink, copy: Copy): string {
  const missing = left.length > 0 ? [copy.share.notInCart(left.map(lineName).join("; "))] : [];
  return [copy.share.cart, url, ...missing].join("\n");
}

function lineText(line: Line, copy: Copy, locale: Locale, amounts: ((net: number) => string) | null): string {
  const notes = [line.optional ? copy.share.optional : null, stateLabel(line.pick, copy, locale)].filter((note) => note !== null);
  const price = amounts && (line.base === null ? copy.prices.unknown : amounts(line.base + line.surcharge));
  const name = price === null ? countedName(line.pick) : `${countedName(line.pick)}: ${price}`;
  const { entry } = line.pick;
  const text = notes.length > 0 ? `${name} (${notes.join(", ")})` : name;
  return entry === null ? text : `${text}\n${productUrl(entry)}`;
}
