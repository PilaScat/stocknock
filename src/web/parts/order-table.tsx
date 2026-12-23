import { formatPercent } from "../../i18n/index.js";
import { choiceName, lineName, priceBasis, stateLabel } from "../../orders/labels.js";
import type { Order } from "../../orders/model.js";
import type { SharedPrices } from "../../orders/share.js";
import { amountOf, vatOf, type Line, type OrderSummary, type PricedChoice } from "../../orders/summary.js";
import { unitPrice } from "../../store/catalog.js";
import { productUrl } from "../../store/regions.js";
import { Icon } from "../components.js";
import { cx, money, sentence, type View } from "../view.js";
import { Port, lineState, portState } from "./port.js";
import { Thumbnail } from "./thumbnail.js";

const ROW = "max-md:grid max-md:grid-cols-[28px_48px_minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-4";
const CELL = "max-md:p-0 md:px-3 md:py-3 md:align-top";
const FIGURE = "whitespace-nowrap text-right font-mono text-[13px] leading-[22px] tabular-nums";

interface TableProps {
  order: Order;
  summary: OrderSummary;
  view: View;
  shared?: SharedPrices;
}

interface RowProps {
  line: Line;
  position: number;
  view: View;
  amount: ((net: number) => string) | null;
  editFrom: string | null;
}

function ItemRow({ line, position, view, amount, editFrom }: RowProps) {
  const { ui } = view.copy;
  const { entry, sku, pieces } = line.pick;
  const total = line.base === null ? null : line.base + line.surcharge;
  const price = entry && unitPrice(entry);
  const unit = price === null || amount === null ? null : amount(price);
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
      <td role="cell" class={cx(CELL, FIGURE, "max-md:col-start-3 max-md:row-start-2 max-md:text-left max-md:text-ink-2", amount === null && "md:pr-6")}>
        <span class="md:hidden">{unit === null ? `× ${pieces}` : `${pieces} × ${unit}`}</span>
        <span class="max-md:hidden">{pieces}</span>
      </td>
      {amount === null ? null : (
        <>
          <td role="cell" class={cx(CELL, FIGURE, "max-md:hidden")}>
            {unit ?? "–"}
          </td>
          <td role="cell" class={cx(CELL, FIGURE, "max-md:col-span-2 max-md:col-start-3 max-md:row-start-2 md:pr-6")}>
            {total === null ? "–" : amount(total)}
          </td>
        </>
      )}
      {editFrom === null ? null : (
        <td role="cell" class={cx(CELL, "max-md:col-start-4 max-md:row-start-1 max-md:-mt-1.5 max-md:-mr-2 md:w-14 md:pr-4 md:pl-0")}>
          <a href={`${editFrom}/${line.itemId}`} aria-label={`${ui.order.change}: ${lineName(line)}`} title={ui.order.change} class="flex size-9 items-center justify-center rounded-lg text-ink-2 hover:bg-raised hover:text-ink md:-mt-1.5">
            <Icon name="pencil" />
          </a>
        </td>
      )}
    </tr>
  );
}

function stepsTo({ totals, taxRate }: OrderSummary, view: View): { label: string; cents: number }[] {
  const { ui } = view.copy;
  return [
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
}

function Totals({ order, summary, view, shared }: TableProps) {
  const { ui, share } = view.copy;
  const { totals, currency, taxRate, lines } = summary;
  const isShared = shared !== undefined;
  const isGross = isShared ? shared === "gross" : totals.gross !== null;
  const rows = isShared ? [] : stepsTo(summary, view);
  const notes = [
    ui.order.basis(priceBasis(order.store, isGross, view.copy)),
    ...(!isShared && order.vat && taxRate === null ? [ui.order.vatUnknown] : []),
    ...(isShared && lines.some(({ optional }) => optional) ? [share.optionalCounted] : []),
    ...(totals.unpriced > 0 ? [ui.order.unpriced(totals.unpriced)] : []),
  ];
  return (
    <div class={cx("flex flex-col items-end gap-1 border-t px-4 py-5 md:pl-6", !isShared && order.state === "open" ? "md:pr-20" : "md:pr-6")}>
      <dl class="grid w-full max-w-80 grid-cols-[1fr_auto] items-baseline gap-x-8 gap-y-1">
        {rows.map(({ label, cents }) => (
          <>
            <dt class="text-ink-2">{label}</dt>
            <dd class={FIGURE}>{money(view, cents, currency)}</dd>
          </>
        ))}
        <dt class="font-medium">{ui.order.total}</dt>
        <dd class="text-right font-mono text-lg font-medium whitespace-nowrap tabular-nums">{money(view, amountOf(summary, isGross), currency)}</dd>
      </dl>
      {notes.map((note) => (
        <p class="text-sm text-ink-2">{note}</p>
      ))}
    </div>
  );
}

export function OrderTable({ order, summary, view, shared }: TableProps) {
  const { items, columns } = view.copy.ui.order;
  const canEdit = shared === undefined && order.state === "open";
  const taxRate = shared === "gross" ? summary.taxRate : null;
  const amount = shared === "none" ? null : (net: number) => money(view, taxRate === null ? net : net + vatOf(net, taxRate), summary.currency);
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
            <th role="columnheader" scope="col" class={cx(head, "text-right", amount === null && "pr-6")}>
              {columns.quantity}
            </th>
            {amount === null ? null : (
              <>
                <th role="columnheader" scope="col" class={cx(head, "text-right")}>
                  {columns.unit}
                </th>
                <th role="columnheader" scope="col" class={cx(head, "pr-6 text-right")}>
                  {columns.total}
                </th>
              </>
            )}
            {canEdit ? (
              <th role="columnheader" scope="col">
                <span class="sr-only">{view.copy.ui.order.change}</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody role="rowgroup" class="max-md:block">
          {summary.lines.map((line, index) => (
            <ItemRow line={line} position={index + 1} view={view} amount={amount} editFrom={canEdit ? `/orders/${order.id}/items` : null} />
          ))}
        </tbody>
      </table>
      {amount === null ? null : <Totals order={order} summary={summary} view={view} shared={shared} />}
    </section>
  );
}
