import { copyFor, formatDate, formatMoney, type Copy, type Locale } from "../i18n/index.js";
import { productUrl } from "../store/regions.js";
import type { CartLink } from "./carts.js";
import { countedName, lineName, priceBasis, stateLabel } from "./labels.js";
import type { Order } from "./model.js";
import { vatOf, type Line, type OrderSummary } from "./summary.js";

export const SHARED_PRICES = ["none", "net", "gross"] as const;
export type SharedPrices = (typeof SHARED_PRICES)[number];

export interface ShareOptions {
  prices: SharedPrices;
  cart: CartLink | null;
  locale: Locale;
  now: number;
  timeZone?: string;
}

export function sharedPricesFor(summary: OrderSummary): SharedPrices[] {
  return summary.taxRate === null ? ["none", "net"] : [...SHARED_PRICES];
}

export function pricesShown(summary: OrderSummary, wanted: SharedPrices): SharedPrices {
  return sharedPricesFor(summary).includes(wanted) ? wanted : "net";
}

export function defaultSharedPrices(order: Order, summary: OrderSummary): SharedPrices {
  return order.vat && summary.taxRate !== null ? "gross" : "net";
}

export function shareMessage(order: Order, summary: OrderSummary, options: ShareOptions): string {
  const copy = copyFor(options.locale);
  const prices = pricesShown(summary, options.prices);
  const amount = (net: number) => formatMoney(prices === "gross" ? net + vatOf(net, summary.taxRate ?? 0) : net, summary.currency, options.locale);
  const lines = summary.lines.map((line) => lineText(line, order, copy, options.locale, prices === "none" ? null : amount));
  const seenAt = Math.min(...summary.lines.map(({ pick }) => pick.entry?.seenAt ?? options.now), options.now);
  const day = formatDate(order.purchase?.at ?? seenAt, options.locale, options.timeZone);
  const ending =
    prices === "none"
      ? [copy.share.datedAvailability(day)]
      : [
          copy.share.total(amount(summary.totals.net), priceBasis(order.store, prices === "gross", copy)),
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

function lineText(line: Line, order: Order, copy: Copy, locale: Locale, amount: ((net: number) => string) | null): string {
  const notes = [line.optional ? copy.share.optional : null, stateLabel(line.pick, copy, locale)].filter((note) => note !== null);
  const price = amount && (line.base === null ? copy.prices.unknown : amount(line.base + line.surcharge));
  const name = price === null ? countedName(line.pick) : `${countedName(line.pick)}: ${price}`;
  const { entry } = line.pick;
  const text = notes.length > 0 ? `${name} (${notes.join(", ")})` : name;
  return entry === null ? text : `${text}\n${productUrl(entry)}`;
}
