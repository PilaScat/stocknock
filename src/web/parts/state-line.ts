import type { Order } from "../../orders/model.js";
import type { OrderSummary } from "../../orders/summary.js";
import { date, day, sentence, type View } from "../view.js";

export function stateLine(order: Order, { ready, available, lines }: OrderSummary, view: View): string {
  const { orders } = view.copy.ui;
  if (lines.length === 0) return orders.noItems;
  if (order.purchase !== null) return sentence(orders.boughtOn(date(view, order.purchase.at)));
  if (ready === true) return available === lines.length ? orders.ready : orders.readyWithout(available, lines.length);
  const next = lines.flatMap(({ restockOn }) => restockOn ?? []).sort()[0];
  return [orders.available(available, lines.length), ...(next === undefined ? [] : [orders.nextReturn(day(view, next))])].join(", ");
}
