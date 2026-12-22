import { z } from "zod";
import { transaction, type Database } from "../db/database.js";
import type { Catalog } from "../store/catalog.js";
import { MAX_ITEMS, ORDER_STATES, alertsSchema, itemInput, orderFields, purchaseSchema, type Order } from "./model.js";
import { OrderError, type Orders } from "./orders.js";

const FORMAT = "stocknock-orders";
const VERSION = 1;
const MAX_ORDERS = 500;

const transferSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(VERSION),
  orders: z
    .array(
      orderFields.extend({
        state: z.enum(ORDER_STATES).default("open"),
        alerts: alertsSchema.default({ ready: true, items: true, restock: true, price: true }),
        items: z.array(itemInput).max(MAX_ITEMS),
        purchase: purchaseSchema.nullable().default(null),
      }),
    )
    .min(1)
    .max(MAX_ORDERS),
});

export type Transfer = z.output<typeof transferSchema>;

export interface ImportReport {
  orders: Order[];
  unknownSkus: string[];
}

export function exportOrders(orders: readonly Order[]): Transfer {
  return {
    format: FORMAT,
    version: VERSION,
    orders: orders.map(({ name, store, vat, country, state, alerts, items, purchase }) => ({
      name,
      store,
      vat,
      country,
      state,
      alerts,
      items: items.map(({ quantity, optional, choices }) => ({ quantity, optional, choices })),
      purchase,
    })),
  };
}

export function importOrders(db: Database, orders: Orders, catalog: Catalog, text: string): ImportReport {
  const transfer = parseTransfer(text);
  const created = transaction(db, () =>
    transfer.orders.map(({ items, alerts, state, purchase, ...input }) => {
      const { id } = orders.create(input, items, alerts);
      if (state !== "open" && purchase === null) throw new OrderError("noFrozenPrices", `${input.name}: a ${state} order needs its frozen prices`, input.name);
      if (state !== "open" && purchase !== null) orders.restore(id, purchase, state);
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
  const detail = `${issue?.path.join(".") ?? ""} ${issue?.message ?? ""}`.trim();
  throw new OrderError("notExport", `The file is not a Stocknock export: ${detail}`, detail);
}
