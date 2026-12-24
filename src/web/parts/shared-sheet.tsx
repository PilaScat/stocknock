import { formatPercent, type Copy } from "../../i18n/index.js";
import { choiceName, stateLabel } from "../../orders/labels.js";
import type { Order } from "../../orders/model.js";
import { basesOf, pricesShown, type Basis, type SharedPrices } from "../../orders/share.js";
import { amountOf, withVat, type Line, type OrderSummary } from "../../orders/summary.js";
import { unitPrice } from "../../store/catalog.js";
import { REGIONS, productUrl, type StoreId } from "../../store/regions.js";
import { Icon, buttonClass } from "../components.js";
import { cx, money, sentence, type View } from "../view.js";
import { Plate, Port, portState, type PortState } from "./port.js";
import { stateLine } from "./state-line.js";
import { Thumbnail } from "./thumbnail.js";

const WAITING_FIRST: readonly PortState[] = ["dashed", "off", "cut", "on"];
const LIT_FIRST: readonly PortState[] = ["on", "dashed", "off", "cut"];
const FIGURE = "font-mono whitespace-nowrap tabular-nums";
const HEAD = "px-3 py-3 text-sm font-medium text-ink-2";
const CELL = "max-md:p-0 md:px-3 md:py-3.5 md:align-top";

interface Bought {
  part: Order;
  summary: OrderSummary;
}

interface Group {
  title: string;
  port: PortState | null;
  lines: readonly Line[];
  taxRate: number | null;
}

interface Column {
  basis: Basis;
  label: string;
}

export interface SheetProps {
  order: Order;
  summary: OrderSummary;
  parts: readonly Bought[];
  prices: SharedPrices;
  cartPath: string;
  view: View;
}

const netOf = ({ base, surcharge }: Line): number | null => (base === null ? null : base + surcharge);
const onBasis = (net: number, basis: Basis, taxRate: number | null): number => withVat(net, basis === "gross" ? taxRate : null);

function labelOf(basis: Basis, store: StoreId, { ui }: Copy): string {
  return basis === "net" && REGIONS[store].taxCountries.length === 0 ? ui.share.withoutTax : ui.share.priceChoices[basis];
}

function groupsOf({ order, summary, parts, view }: SheetProps): Group[] {
  const { legend } = view.copy.ui.order;
  const { lines, taxRate } = summary;
  const own: Group[] =
    order.purchase === null
      ? WAITING_FIRST.map((state) => ({ title: legend[state], port: state, lines: lines.filter((line) => portState(line) === state), taxRate }))
      : [{ title: stateLine(order, summary, view), port: null, lines, taxRate }];
  const bought = parts.map(({ part, summary: each }): Group => ({ title: stateLine(part, each, view), port: null, lines: each.lines, taxRate: each.taxRate }));
  return [...own, ...bought].filter((group) => group.lines.length > 0);
}

function Totals({ order, summary, parts, columns, view }: SheetProps & { columns: readonly Column[] }) {
  const { ui } = view.copy;
  const all = [summary, ...parts.map((part) => part.summary)];
  const sum = (basis: Basis) => all.reduce((total, each) => total + amountOf(each, basis === "gross"), 0);
  const rates = new Set(all.map(({ taxRate }) => taxRate));
  const rows =
    columns.length === 1
      ? columns.map(({ basis }) => ({ label: sentence(ui.order.total, labelOf(basis, order.store, view.copy)), cents: sum(basis) }))
      : [
          { label: ui.share.priceChoices.net, cents: sum("net") },
          ...(rates.size === 1 && summary.taxRate !== null ? [{ label: ui.order.vat(formatPercent(summary.taxRate, view.locale)), cents: sum("gross") - sum("net") }] : []),
          { label: ui.share.priceChoices.gross, cents: sum("gross") },
        ];
  return (
    <dl class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-10 gap-y-1.5 max-md:border-t max-md:border-edge max-md:pt-5">
      {rows.map(({ label, cents }, index) => {
        const isLast = index === rows.length - 1;
        return (
          <>
            <dt class={isLast ? "font-medium" : "text-ink-2"}>{label}</dt>
            <dd class={cx(FIGURE, "text-right", isLast ? "text-xl font-medium" : "text-[15px]")}>{money(view, cents, summary.currency)}</dd>
          </>
        );
      })}
    </dl>
  );
}

function Overview(props: SheetProps & { columns: readonly Column[] }) {
  const { order, summary, parts, columns, cartPath, view } = props;
  const { ui } = view.copy;
  const all = [summary, ...parts.map((part) => part.summary)].flatMap(({ lines }) => lines);
  const states = summary.lines.map(portState).sort((a, b) => LIT_FIRST.indexOf(a) - LIT_FIRST.indexOf(b));
  return (
    <Plate>
      <div class="grid items-center gap-x-12 gap-y-6 md:grid-cols-[minmax(0,1fr)_auto]">
        <div class="flex flex-col gap-4">
          {order.purchase === null && states.length > 0 ? (
            <span class="-ml-1 flex flex-wrap gap-x-1.5 gap-y-2 md:gap-x-2" aria-hidden="true">
              {states.map((state) => (
                <Port state={state} class="h-7 w-9 md:h-8 md:w-10" />
              ))}
            </span>
          ) : null}
          <div>
            <p class="text-lg font-medium text-balance">{stateLine(order, summary, view)}</p>
            {order.purchase === null ? null : <p class="text-ink-2">{ui.order.itemCount(all.length)}</p>}
          </div>
          {order.state === "open" && summary.available > 0 ? (
            <div class="flex flex-col items-start gap-2">
              <a href={cartPath} target="_blank" rel="noopener noreferrer nofollow" class={buttonClass("primary")}>
                <Icon name="externalLink" />
                {ui.shared.openCart}
              </a>
              <p class="text-sm text-ink-2">{ui.shared.cartHint}</p>
            </div>
          ) : null}
        </div>
        {columns.length === 0 ? null : <Totals {...props} />}
      </div>
    </Plate>
  );
}

function Amount({ label, total, unit, isStrong }: { label: string | null; total: string; unit: string | null; isStrong: boolean }) {
  return (
    <td role="cell" class={cx(CELL, "text-right max-md:col-span-full max-md:flex max-md:items-baseline max-md:gap-3 md:last:pr-6")}>
      {label === null ? null : <span class="text-sm text-ink-2 md:hidden">{label}</span>}
      <span class="flex flex-1 md:flex-col max-md:flex-row-reverse max-md:items-baseline max-md:gap-3">
        <span class={cx(FIGURE, "text-[13px] leading-[22px]", isStrong ? "text-ink" : "text-ink-2")}>{total}</span>
        {unit === null ? null : <span class={cx(FIGURE, "text-xs text-ink-2")}>{unit}</span>}
      </span>
    </td>
  );
}

function ItemRow({ line, group, columns, currency, view }: { line: Line; group: Group; columns: readonly Column[]; currency: string; view: View }) {
  const { ui } = view.copy;
  const { entry, sku, pieces } = line.pick;
  const first = line.choices[0];
  const net = netOf(line);
  const price = entry && unitPrice(entry);
  const amount = (cents: number, basis: Basis) => money(view, onBasis(cents, basis, group.taxRate), currency);
  const notes = sentence(group.port === null ? null : stateLabel(line.pick, view.copy, view.locale), line.optional ? ui.order.optional : null);
  return (
    <tr role="row" class="border-t max-md:grid max-md:grid-cols-[48px_minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-1 max-md:px-4 max-md:py-4">
      <td role="cell" class={cx(CELL, "md:w-[84px] md:pl-6")}>
        <Thumbnail entry={entry} />
      </td>
      <td role="cell" class={cx(CELL, "min-w-0 max-md:mb-1")}>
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
        {notes === "" ? null : <p class="text-sm text-ink-2">{notes}</p>}
        {first && first.sku !== sku ? <p class="text-sm text-ink-2">{ui.order.inPlaceOf(choiceName(first))}</p> : null}
      </td>
      <td role="cell" class={cx(CELL, FIGURE, "text-right text-[13px] leading-[22px]", columns.length === 0 && "md:pr-6")}>
        <span class="md:hidden">× </span>
        {pieces}
      </td>
      {columns.map(({ basis, label }, index) => (
        <Amount
          label={columns.length > 1 ? label : null}
          total={net === null ? "–" : amount(net, basis)}
          unit={price === null || pieces === 1 ? null : ui.shared.each(amount(price, basis))}
          isStrong={index === columns.length - 1}
        />
      ))}
    </tr>
  );
}

function GroupHead({ group, columns, currency, view }: { group: Group; columns: readonly Column[]; currency: string; view: View }) {
  const net = group.lines.reduce((sum, line) => sum + (netOf(line) ?? 0), 0);
  return (
    <tr role="row" class="border-t bg-raised max-md:block max-md:px-4 max-md:py-2.5">
      <th role="rowheader" scope="rowgroup" colspan={3} class="text-left font-medium max-md:block max-md:p-0 md:py-2.5 md:pr-3 md:pl-6">
        <span class="flex items-center gap-3 max-md:text-sm">
          {group.port === null ? null : <Port state={group.port} />}
          {group.title}
          <span class="font-normal whitespace-nowrap text-ink-2 max-md:ml-auto">{view.copy.ui.order.itemCount(group.lines.length)}</span>
        </span>
      </th>
      {columns.map(({ basis }, index) => (
        <td role="cell" class={cx(FIGURE, "px-3 text-right text-[13px] max-md:hidden md:last:pr-6", index < columns.length - 1 && "text-ink-2")}>
          {money(view, onBasis(net, basis, group.taxRate), currency)}
        </td>
      ))}
    </tr>
  );
}

function Items({ groups, columns, currency, view }: { groups: readonly Group[]; columns: readonly Column[]; currency: string; view: View }) {
  const { share } = view.copy;
  const { order } = view.copy.ui;
  const lines = groups.flatMap((group) => group.lines);
  const unpriced = lines.filter(({ base }) => base === null).length;
  const notes = columns.length === 0 ? [] : [...(lines.some(({ optional }) => optional) ? [share.optionalCounted] : []), ...(unpriced > 0 ? [order.unpriced(unpriced)] : [])];
  return (
    <section class="overflow-hidden rounded-xl border bg-card">
      <h2 class="sr-only">{order.items}</h2>
      <table role="table" class="w-full border-collapse max-md:block">
        <thead role="rowgroup" class="max-md:sr-only">
          <tr role="row">
            <th role="columnheader" scope="col" colspan={2} class={cx(HEAD, "pl-6 text-left")}>
              {order.columns.item}
            </th>
            <th role="columnheader" scope="col" class={cx(HEAD, "w-24 text-right last:pr-6")}>
              {order.columns.quantity}
            </th>
            {columns.map(({ label }) => (
              <th role="columnheader" scope="col" class={cx(HEAD, "w-40 text-right last:pr-6")}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody role="rowgroup" class="max-md:block max-md:first-of-type:[&>tr:first-child]:border-t-0">
            {groups.length > 1 ? <GroupHead group={group} columns={columns} currency={currency} view={view} /> : null}
            {group.lines.map((line) => (
              <ItemRow line={line} group={group} columns={columns} currency={currency} view={view} />
            ))}
          </tbody>
        ))}
      </table>
      {notes.length === 0 ? null : <p class="border-t px-4 py-4 text-sm text-ink-2 md:px-6">{notes.join(". ")}</p>}
    </section>
  );
}

export function SharedSheet(props: SheetProps) {
  const { order, summary, parts, view } = props;
  const prices = pricesShown(props.prices, summary, ...parts.map((part) => part.summary));
  const columns = basesOf(prices).map((basis) => ({ basis, label: labelOf(basis, order.store, view.copy) }));
  const groups = groupsOf(props);
  return (
    <>
      <Overview {...props} columns={columns} />
      {groups.length === 0 ? null : <Items groups={groups} columns={columns} currency={summary.currency} view={view} />}
    </>
  );
}
