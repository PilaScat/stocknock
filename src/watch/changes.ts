import { z } from "zod";
import type { Line, OrderSummary, PricedChoice } from "../orders/summary.js";
import { unitPrice } from "../store/catalog.js";
import { UNLISTED } from "../store/status.js";

const itemSnapshot = z.object({
  availability: z.enum(["available", "preorder", "missing", "unlisted"]),
  restockOn: z.string().nullable(),
  passed: z.string().nullable(),
  counted: z.string(),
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
  | { kind: "price"; line: Line; from: number; to: number }
  | { kind: "switched"; line: Line; replaced: PricedChoice; from: number; to: number };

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
  const prices = line.choices.flatMap(({ sku, entry }) => {
    const price = entry && unitPrice(entry);
    return price === null ? [] : [[sku, price] as const];
  });
  const passed = isPassed(line, today) ? line.restockOn : (before?.passed ?? null);
  return { availability, restockOn: line.restockOn, passed, counted: line.pick.sku, prices: { ...before?.prices, ...Object.fromEntries(prices) } };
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
  return [...availabilityChange(line, before), ...restockChange(line, before, today), ...(line.pick.sku === before.counted ? priceChange(line, before) : switchChange(line, before))];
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
  const to = line.pick.entry && unitPrice(line.pick.entry);
  return from === undefined || to === null || from === to ? [] : [{ kind: "price", line, from, to }];
}

function switchChange(line: Line, before: ItemSnapshot): ItemChange[] {
  const replaced = line.choices.find(({ sku }) => sku === before.counted);
  const price = before.prices[before.counted];
  if (replaced === undefined || price === undefined || line.base === null) return [];
  const from = price * replaced.pieces;
  const to = line.base + line.surcharge;
  return from === to ? [] : [{ kind: "switched", line, replaced, from, to }];
}
