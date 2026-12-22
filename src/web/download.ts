import type { Order } from "../orders/model.js";
import { exportOrders } from "../orders/transfer.js";
import type { Ctx } from "./http.js";

export function download(c: Ctx, name: string, orders: readonly Order[]): Response {
  c.header("cache-control", "no-store");
  c.header("content-disposition", `attachment; filename="${name}.json"`);
  return c.body(`${JSON.stringify(exportOrders(orders), null, 2)}\n`, 200, { "content-type": "application/json" });
}
