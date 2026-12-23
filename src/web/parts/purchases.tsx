import type { Order } from "../../orders/model.js";
import { priceBasis } from "../../orders/labels.js";
import type { SharedPrices } from "../../orders/share.js";
import { amountOf, type OrderSummary } from "../../orders/summary.js";
import { Panel, linkClass } from "../components.js";
import { money, type View } from "../view.js";
import { stateLine } from "./state-line.js";

const FIGURE = "text-right font-mono whitespace-nowrap tabular-nums";

export interface PurchasesProps {
  order: Order;
  summary: OrderSummary;
  parts: readonly { part: Order; summary: OrderSummary }[];
  view: View;
  shared?: SharedPrices;
}

export function Purchases({ order, summary, parts, view, shared }: PurchasesProps) {
  const { purchases, itemCount, wholeTotal, basis } = view.copy.ui.order;
  const all = [summary, ...parts.map((part) => part.summary)];
  const isGross = (shared === undefined ? order.vat : shared === "gross") && all.every(({ taxRate }) => taxRate !== null);
  const amount = (cents: number) => money(view, cents, summary.currency);
  return (
    <Panel title={purchases}>
      <ul class="divide-y">
        {parts.map(({ part, summary: bought }) => (
          <li class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 py-3 first:pt-0">
            <span class="flex flex-wrap gap-x-4">
              {shared === undefined ? (
                <a href={`/orders/${part.id}`} class={linkClass}>
                  {stateLine(part, bought, view)}
                </a>
              ) : (
                <span>{stateLine(part, bought, view)}</span>
              )}
              <span class="text-ink-2">{itemCount(bought.lines.length)}</span>
            </span>
            {shared === "none" ? null : <span class={`text-[13px] ${FIGURE}`}>{amount(amountOf(bought, isGross))}</span>}
          </li>
        ))}
      </ul>
      {shared === "none" ? null : (
        <>
          <p class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 border-t pt-4 font-medium">
            <span>{wholeTotal}</span>
            <span class={`text-lg ${FIGURE}`}>{amount(all.reduce((sum, each) => sum + amountOf(each, isGross), 0))}</span>
          </p>
          <p class="text-right text-sm text-ink-2">{basis(priceBasis(order.store, isGross, view.copy))}</p>
        </>
      )}
    </Panel>
  );
}
