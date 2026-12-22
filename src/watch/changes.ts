import { z } from "zod";
import type { Line, OrderSummary } from "../orders/summary.js";
import type { CatalogItem } from "../store/catalog.js";
import { UNLISTED } from "../store/status.js";

const itemSnapshot = z.object({
  availability: z.enum(["available", "preorder", "missing", "unlisted"]),
  restockOn: z.string().nullable(),
  passed: z.string().nullable(),
  prices: z.record(z.string(), z.number()),
});
type ItemSnapshot = z.infer<typeof itemSnapshot>;

export const snapshotSchema = z.object({
  ready: z.boolean().nullable(),
  net: z.number(),
  items: z.record(z.string(), itemSnapshot),
});
export type Snapshot = z.infer<typeof snapshotSchema>;

export type ItemChange =
  | { kind: "available" | "gone" | "unlisted" | "preorder"; line: Line }
  | { kind: "restock"; line: Line; from: string | null; to: string | null }
  | { kind: "passed"; line: Line; on: string }
  | { kind: "price"; line: Line; from: number; to: number };

export interface Changes {
  ready: boolean | null;
  previousNet: number;
  items: ItemChange[];
}

export interface SnapshotOptions {
  today: string;
  previous: Snapshot | null;
  isCurrent: (seenAt: number) => boolean;
}

export function snapshotOf(summary: OrderSummary, { today, previous, isCurrent }: SnapshotOptions): Snapshot {
  const items = Object.fromEntries(
    summary.lines.flatMap((line) => {
      const before = previous?.items[line.itemId];
      if (line.availability === "unknown" || (!before && !isJustRead(line, isCurrent))) return before ? [[line.itemId, before] as const] : [];
      return [[line.itemId, itemSnapshotOf(line, line.availability, today, before)] as const];
    }),
  );
  return { ready: isReadyKnown(summary, items) ? summary.ready : null, net: summary.totals.net, items };
}

function isJustRead({ choices }: Line, isCurrent: (seenAt: number) => boolean): boolean {
  return choices.every(({ entry }) => entry === null || entry.status === UNLISTED || isCurrent(entry.seenAt));
}

function isReadyKnown({ lines }: OrderSummary, items: Snapshot["items"]): boolean {
  const required = lines.filter(({ optional }) => !optional);
  const isKept = ({ itemId }: Line) => String(itemId) in items;
  return required.every(isKept) || required.some((line) => isKept(line) && line.availability !== "available");
}

function itemSnapshotOf(line: Line, availability: ItemSnapshot["availability"], today: string, before: ItemSnapshot | undefined): ItemSnapshot {
  const prices = line.choices.flatMap(({ sku, entry }) => unitPrice(entry).map((price) => [sku, price] as const));
  const passed = isPassed(line, today) ? line.restockOn : (before?.passed ?? null);
  return { availability, restockOn: line.restockOn, passed, prices: { ...before?.prices, ...Object.fromEntries(prices) } };
}

function isPassed(line: Line, today: string): boolean {
  return line.restockOn !== null && line.restockOn < today;
}

export function changesBetween(previous: Snapshot, summary: OrderSummary, today: string): Changes {
  return {
    ready: previous.ready !== null && summary.ready !== null && previous.ready !== summary.ready ? summary.ready : null,
    previousNet: previous.net,
    items: summary.lines.flatMap((line) => {
      const before = previous.items[line.itemId];
      return before && line.availability !== "unknown" ? changesOf(line, before, today) : [];
    }),
  };
}

function changesOf(line: Line, before: ItemSnapshot, today: string): ItemChange[] {
  return [...availabilityChange(line, before), ...restockChange(line, before, today), ...priceChange(line, before)];
}

function availabilityChange(line: Line, before: ItemSnapshot): ItemChange[] {
  if (line.availability === before.availability) return [];
  if (line.availability === "available" || line.availability === "unlisted" || line.availability === "preorder") return [{ kind: line.availability, line }];
  return before.availability === "available" ? [{ kind: "gone", line }] : [];
}

function restockChange(line: Line, before: ItemSnapshot, today: string): ItemChange[] {
  if (line.availability === "available" || line.availability === "unlisted") return [];
  if (line.restockOn !== before.restockOn) return [{ kind: "restock", line, from: before.restockOn, to: line.restockOn }];
  return line.restockOn !== null && isPassed(line, today) && before.passed !== line.restockOn ? [{ kind: "passed", line, on: line.restockOn }] : [];
}

function priceChange(line: Line, before: ItemSnapshot): ItemChange[] {
  const from = before.prices[line.pick.sku];
  return unitPrice(line.pick.entry).flatMap((to) => (from === undefined || from === to ? [] : [{ kind: "price", line, from, to }]));
}

function unitPrice(entry: CatalogItem | null): number[] {
  return entry === null || entry.price === null ? [] : [entry.price + entry.surcharge];
}
