import type { CatalogItem } from "../store/catalog.js";
import { REGIONS } from "../store/regions.js";
import { UNLISTED, isPreorderOpen, isPurchasable } from "../store/status.js";
import type { Order, OrderItem } from "./model.js";

export interface PricedChoice {
  sku: string;
  pieces: number;
  entry: CatalogItem | null;
}

export type Availability = "available" | "preorder" | "missing" | "unlisted" | "unknown";

export interface Line {
  itemId: number;
  optional: boolean;
  availability: Availability;
  pick: PricedChoice;
  choices: PricedChoice[];
  returning: PricedChoice | null;
  restockOn: string | null;
  base: number | null;
  surcharge: number;
}

export interface Totals {
  base: number;
  surcharge: number;
  net: number;
  vat: number | null;
  gross: number | null;
  unpriced: number;
}

export interface OrderSummary {
  lines: Line[];
  ready: boolean | null;
  available: number;
  currency: string;
  taxRate: number | null;
  totals: Totals;
}

export interface PriceSource {
  find(sku: string): CatalogItem | null;
  taxRate: number | null;
}

const TAX_PRECISION = 10_000;

export function vatOf(net: number, taxRate: number): number {
  return Math.round((net * Math.round(taxRate * TAX_PRECISION)) / TAX_PRECISION);
}

export function withVat(net: number, taxRate: number | null): number {
  return taxRate === null ? net : net + vatOf(net, taxRate);
}

export function amountOf({ totals, taxRate }: OrderSummary, isGross: boolean): number {
  return withVat(totals.net, isGross ? taxRate : null);
}

export function summarize(order: Order, source: PriceSource): OrderSummary {
  const lines = order.items.map((item) => lineOf(item, source));
  const required = lines.filter(({ optional }) => !optional);
  const isKnown = required.length > 0 && required.every(({ availability }) => availability !== "unknown");
  return {
    lines,
    ready: isKnown ? required.every(({ availability }) => availability === "available") : null,
    available: lines.filter(({ availability }) => availability === "available").length,
    currency: REGIONS[order.store].currency,
    taxRate: source.taxRate,
    totals: totalsOf(lines, order.vat ? source.taxRate : null),
  };
}

function lineOf(item: OrderItem, source: PriceSource): Line {
  const choices = item.choices.map(({ sku, multiplier }): PricedChoice => ({ sku, pieces: item.quantity * multiplier, entry: source.find(sku) }));
  const pick = choices.find(({ entry }) => entry !== null && isPurchasable(entry.status)) ?? choices[0];
  if (pick === undefined) throw new Error(`Item ${item.id} has no choice`);
  const availability = availabilityOf(choices);
  const returning = availability === "available" ? null : firstBack(choices);
  const price = pick.entry?.price ?? null;
  return {
    itemId: item.id,
    optional: item.optional,
    availability,
    pick,
    choices,
    returning,
    restockOn: returning?.entry?.restockOn ?? null,
    base: price === null ? null : price * pick.pieces,
    surcharge: price === null ? 0 : (pick.entry?.surcharge ?? 0) * pick.pieces,
  };
}

function availabilityOf(choices: PricedChoice[]): Availability {
  const statuses = choices.flatMap(({ entry }) => (entry ? [entry.status] : []));
  if (statuses.length === 0) return "unknown";
  if (statuses.some(isPurchasable)) return "available";
  if (statuses.some(isPreorderOpen)) return "preorder";
  return statuses.every((status) => status === UNLISTED) ? "unlisted" : "missing";
}

function firstBack(choices: PricedChoice[]): PricedChoice | null {
  const dateOf = ({ entry }: PricedChoice) => entry?.restockOn ?? "";
  return choices.filter((choice) => dateOf(choice) !== "").sort((a, b) => dateOf(a).localeCompare(dateOf(b)))[0] ?? null;
}

function totalsOf(lines: Line[], taxRate: number | null): Totals {
  const base = lines.reduce((sum, line) => sum + (line.base ?? 0), 0);
  const surcharge = lines.reduce((sum, line) => sum + line.surcharge, 0);
  const net = base + surcharge;
  const vat = taxRate === null ? null : vatOf(net, taxRate);
  return { base, surcharge, net, vat, gross: vat === null ? null : net + vat, unpriced: lines.filter((line) => line.base === null).length };
}
