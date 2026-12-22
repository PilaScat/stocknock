import { z } from "zod";
import { transaction, type Database } from "../db/database.js";
import type { Catalog } from "../store/catalog.js";
import { ALL_ALERTS, MAX_ITEMS, ORDER_STATES, alertsSchema, itemInput, orderFields, purchaseSchema, type Order } from "./model.js";
import { OrderError, type Orders } from "./orders.js";

const FORMAT = "stocknock-orders";
const VERSION = 1;
const MAX_ORDERS = 500;

const transferOrder = orderFields.extend({
  state: z.enum(ORDER_STATES).default("open"),
  alerts: alertsSchema.default(ALL_ALERTS),
  items: z.array(itemInput).max(MAX_ITEMS),
  purchase: purchaseSchema.nullable().default(null),
  partOf: z.number().int().min(0).optional(),
});

function isPartInPlace({ state, partOf }: z.output<typeof transferOrder>, place: number, orders: readonly z.output<typeof transferOrder>[]): boolean {
  return partOf === undefined || (state !== "open" && partOf < place && orders[partOf]?.partOf === undefined);
}

const transferSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(VERSION),
  orders: z.array(transferOrder).min(1).max(MAX_ORDERS).refine((orders) => orders.every(isPartInPlace), "A part must be a bought order, after the one it belongs to"),
});

export type Transfer = z.output<typeof transferSchema>;

export interface ImportReport {
  orders: Order[];
  unknownSkus: string[];
}

export function exportOrders(orders: readonly Order[]): Transfer {
  const places = new Map(orders.map(({ id }, place) => [id, place]));
  return {
    format: FORMAT,
    version: VERSION,
    orders: orders.map(({ name, store, vat, country, state, alerts, items, purchase, partOf }) => ({
      name,
      store,
      vat,
      country,
      state,
      alerts,
      items: items.map(({ quantity, optional, choices }) => ({ quantity, optional, choices })),
      purchase,
      partOf: partOf === null ? undefined : places.get(partOf),
    })),
  };
}

export function importOrders(db: Database, orders: Orders, catalog: Catalog, text: string): ImportReport {
  const transfer = parseTransfer(text);
  const ids: number[] = [];
  const created = transaction(db, () =>
    transfer.orders.map(({ items, alerts, state, purchase, partOf, ...input }) => {
      const { id } = orders.create(input, items, alerts);
      ids.push(id);
      if (state !== "open" && purchase === null) throw new OrderError("noFrozenPrices", `${input.name}: a ${state} order needs its frozen prices`, input.name);
      if (state !== "open" && purchase !== null) orders.restore(id, purchase, state, partOf === undefined ? null : (ids[partOf] ?? null));
      return orders.get(id);
    }),
  );
  const missing = created.flatMap((order) =>
    order.items.flatMap(({ choices }) => choices.filter(({ sku }) => order.purchase === null && catalog.find(order.store, sku) === null)),
  );
  return { orders: created, unknownSkus: [...new Set(missing.map(({ sku }) => sku))] };
}

function parseTransfer(text: string): Transfer {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new OrderError("notJson", "The file is not JSON");
  }
  const result = transferSchema.safeParse(body);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  const place = issue?.path.join(".") ?? "";
  throw new OrderError("notExport", `The file is not a Stocknock export: ${place} ${issue?.message ?? ""}`, place || null);
}
