import { formatPercent } from "../../i18n/index.js";
import { choiceName, lineName, priceBasis, stateLabel } from "../../orders/labels.js";
import type { Order } from "../../orders/model.js";
import type { Line, OrderSummary, PricedChoice } from "../../orders/summary.js";
import { unitPrice } from "../../store/catalog.js";
import { productUrl } from "../../store/regions.js";
import { Icon } from "../components.js";
import { cx, money, sentence, type View } from "../view.js";
import { Port, lineState, portState } from "./port.js";
import { Thumbnail } from "./thumbnail.js";

const ROW = "max-md:grid max-md:grid-cols-[28px_48px_minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-4";
const CELL = "max-md:p-0 md:px-3 md:py-3 md:align-top";
const FIGURE = "whitespace-nowrap text-right font-mono text-[13px] leading-[22px] tabular-nums";

function ItemRow({ line, position, order, view }: { line: Line; position: number; order: Order; view: View }) {
  const { ui } = view.copy;
  const { entry, sku, pieces } = line.pick;
  const total = line.base === null ? null : line.base + line.surcharge;
  const amount = (cents: number) => money(view, cents, entry?.currency ?? "EUR");
  const price = entry && unitPrice(entry);
  const unit = price === null ? null : amount(price);
  const others = line.choices.filter((choice) => choice.sku !== sku);
  const first = line.choices[0];
  const state = portState(line);
  const withState = (choice: PricedChoice) =>
    [choiceName(choice), state === "on" ? null : stateLabel(choice, view.copy, view.locale)].filter(Boolean).join(", ");
  return (
    <tr id={`item-${line.itemId}`} role="row" class={cx("scroll-mt-6 border-t target:bg-raised", ROW)}>
      <td role="cell" class={cx(CELL, "md:w-12 md:pl-6")}>
        <span class="flex flex-col items-center gap-0.5">
          <span class="font-mono text-xs text-ink-2">{position}</span>
          <Port state={state} />
        </span>
      </td>
      <td role="cell" class={cx(CELL, "md:w-[72px]")}>
        <Thumbnail entry={entry} />
      </td>
      <td role="cell" class={cx(CELL, "min-w-0")}>
        <p class="font-medium break-words">
          {entry ? (
            <a href={productUrl(entry)} target="_blank" rel="noopener noreferrer" class="underline-offset-4 hover:underline">
              {choiceName(line.pick)}
            </a>
          ) : (
            sku
          )}
        </p>
        <p class="font-mono text-[13px] break-words text-ink-2">{entry?.displaySku ?? sku}</p>
        <p class={cx("text-sm", state === "on" ? "text-accent" : "text-ink-2")}>
          {sentence(lineState(line, view), line.optional ? ui.order.optional : null)}
        </p>
        {first && first.sku !== sku ? <p class="text-sm text-ink-2">{ui.order.inPlaceOf(choiceName(first))}</p> : null}
        {others.length > 0 && first?.sku === sku ? <p class="text-sm text-ink-2">{ui.order.also(others.map(withState).join("; "))}</p> : null}
        {entry?.quantityDiscount ? <p class="text-sm text-ink-2">{ui.order.quantityDiscount}</p> : null}
      </td>
      <td role="cell" class={cx(CELL, FIGURE, "max-md:col-start-3 max-md:row-start-2 max-md:text-left max-md:text-ink-2")}>
        <span class="md:hidden">{unit === null ? `× ${pieces}` : `${pieces} × ${unit}`}</span>
        <span class="max-md:hidden">{pieces}</span>
      </td>
      <td role="cell" class={cx(CELL, FIGURE, "max-md:hidden")}>
        {unit ?? "–"}
      </td>
      <td role="cell" class={cx(CELL, FIGURE, "max-md:col-span-2 max-md:col-start-3 max-md:row-start-2 md:pr-6")}>
        {total === null ? "–" : amount(total)}
      </td>
      {order.state === "open" ? (
        <td role="cell" class={cx(CELL, "max-md:col-start-4 max-md:row-start-1 max-md:-mt-1.5 max-md:-mr-2 md:w-14 md:pr-4 md:pl-0")}>
          <a href={`/orders/${order.id}/items/${line.itemId}`} aria-label={`${ui.order.change}: ${lineName(line)}`} title={ui.order.change} class="flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-raised hover:text-ink md:-mt-1.5">
            <Icon name="pencil" />
          </a>
        </td>
      ) : null}
    </tr>
  );
}

function Totals({ order, summary, view }: { order: Order; summary: OrderSummary; view: View }) {
  const { ui } = view.copy;
  const { totals, currency, taxRate } = summary;
  const rows = [
    ...(totals.surcharge > 0
      ? [
          { label: ui.order.base, cents: totals.base },
          { label: ui.order.surcharge, cents: totals.surcharge },
        ]
      : []),
    ...(totals.vat !== null && taxRate !== null
      ? [
          ...(totals.surcharge > 0 ? [] : [{ label: ui.order.base, cents: totals.net }]),
          { label: ui.order.vat(formatPercent(taxRate, view.locale)), cents: totals.vat },
        ]
      : []),
  ];
  return (
    <div class={cx("flex flex-col items-end gap-1 border-t px-4 py-5 md:pl-6", order.state === "open" ? "md:pr-20" : "md:pr-6")}>
      <dl class="grid w-full max-w-80 grid-cols-[1fr_auto] items-baseline gap-x-8 gap-y-1">
        {rows.map(({ label, cents }) => (
          <>
            <dt class="text-ink-2">{label}</dt>
            <dd class={FIGURE}>{money(view, cents, currency)}</dd>
          </>
        ))}
        <dt class="font-medium">{ui.order.total}</dt>
        <dd class="text-right font-mono text-lg font-medium whitespace-nowrap tabular-nums">{money(view, totals.gross ?? totals.net, currency)}</dd>
      </dl>
      <p class="text-sm text-ink-2">{ui.order.basis(priceBasis(order.store, totals.gross !== null, view.copy))}</p>
      {order.vat && taxRate === null ? <p class="text-sm text-ink-2">{ui.order.vatUnknown}</p> : null}
      {totals.unpriced > 0 ? <p class="text-sm text-ink-2">{ui.order.unpriced(totals.unpriced)}</p> : null}
    </div>
  );
}

export function OrderTable({ order, summary, view }: { order: Order; summary: OrderSummary; view: View }) {
  const { items, columns } = view.copy.ui.order;
  const head = "px-3 py-3 text-sm font-medium text-ink-2";
  return (
    <section class="overflow-hidden rounded-xl border bg-card">
      <h2 class="sr-only">{items}</h2>
      <table role="table" class="w-full border-collapse max-md:block">
        <thead role="rowgroup" class="max-md:sr-only">
          <tr role="row">
            <th role="columnheader" scope="col" colspan={3} class={cx(head, "pl-6 text-left")}>
              {columns.item}
            </th>
            <th role="columnheader" scope="col" class={cx(head, "text-right")}>
              {columns.quantity}
            </th>
            <th role="columnheader" scope="col" class={cx(head, "text-right")}>
              {columns.unit}
            </th>
            <th role="columnheader" scope="col" class={cx(head, "pr-6 text-right")}>
              {columns.total}
            </th>
            {order.state === "open" ? (
              <th role="columnheader" scope="col">
                <span class="sr-only">{view.copy.ui.order.change}</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody role="rowgroup" class="max-md:block">
          {summary.lines.map((line, index) => (
            <ItemRow line={line} position={index + 1} order={order} view={view} />
          ))}
        </tbody>
      </table>
      <Totals order={order} summary={summary} view={view} />
    </section>
  );
}
