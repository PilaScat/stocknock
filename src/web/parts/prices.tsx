import { choiceName, priceBasis } from "../../orders/labels.js";
import type { Order } from "../../orders/model.js";
import type { OrderSummary } from "../../orders/summary.js";
import { unitPrice, type Catalog, type PricePoint } from "../../store/catalog.js";
import { linkClass } from "../components.js";
import { date, money, type View } from "../view.js";

const HEIGHT = 24;
const MARGIN = 4;
const figureClass = "font-mono text-[13px] whitespace-nowrap";

interface Scale {
  from: number;
  now: number;
  label: (price: number, from: number, to: number) => string;
}

function Steps({ name, points, scale: { from, now, label } }: { name: string; points: readonly PricePoint[]; scale: Scale }) {
  const percent = (ms: number) => `${((ms / (now - from)) * 100).toFixed(3)}%`;
  const prices = points.map(({ price }) => price);
  const [lowest, highest] = [Math.min(...prices), Math.max(...prices)];
  const y = (price: number) => (HEIGHT - MARGIN - ((price - lowest) / (highest - lowest)) * (HEIGHT - 2 * MARGIN)).toFixed(1);
  const steps = points.map((point, index) => ({ ...point, end: points[index + 1]?.at ?? now, next: points[index + 1]?.price }));
  return (
    <svg width="100%" height={HEIGHT} role="img" aria-label={name} class="block">
      {steps.map(({ at, end, price, next }) => (
        <>
          <line class="price-step" x1={percent(at - from)} x2={percent(end - from)} y1={y(price)} y2={y(price)} />
          {next === undefined ? null : <line class="price-step" x1={percent(end - from)} x2={percent(end - from)} y1={y(price)} y2={y(next)} />}
        </>
      ))}
      {steps.map(({ at, end, price }) => (
        <rect class="span-hit" x={percent(at - from)} width={percent(end - at)} y="0" height={HEIGHT} data-tip={label(price, at, end)} />
      ))}
    </svg>
  );
}

export function PriceChanges({ order, summary, catalog, view }: { order: Order; summary: OrderSummary; catalog: Catalog; view: View }) {
  const { prices, timeline, order: text } = view.copy.ui;
  const items = summary.lines.map(({ pick }, index) => ({ name: choiceName(pick), position: index + 1, today: pick.entry && unitPrice(pick.entry), points: catalog.priceHistory(order.store, pick.sku) }));
  const changed = items.filter(({ points }) => points.length > 1);
  const from = Math.min(...items.flatMap(({ points }) => points[0]?.at ?? []));
  const amount = (price: number) => money(view, price, summary.currency);
  const scale: Scale = {
    from,
    now: view.now,
    label: (price, start, end) => timeline.span(amount(price), date(view, start), end === view.now ? timeline.now : date(view, end)),
  };
  return (
    <section class="rounded-xl border bg-card p-4 md:p-6">
      <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 class="text-lg font-medium">{prices.title}</h2>
        {Number.isFinite(from) ? <p class="text-sm text-ink-2">{prices.since(date(view, from))}</p> : null}
      </div>
      {changed.length === 0 ? (
        <p class="mt-3 text-ink-2">{prices.none}</p>
      ) : (
        <>
          <div class="mt-5 grid grid-cols-1 gap-y-3 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)_auto_auto_auto] md:items-center md:gap-x-6 md:gap-y-1">
            <span class="max-md:hidden md:col-span-2"></span>
            {[prices.lowest, prices.highest, prices.today].map((label) => (
              <span aria-hidden="true" class="text-right text-sm text-ink-2 max-md:hidden">
                {label}
              </span>
            ))}
            {changed.map(({ name, position, today, points }) => {
              const seen = points.map(({ price }) => price);
              const figures = [
                [prices.lowest, Math.min(...seen)],
                [prices.highest, Math.max(...seen)],
                [prices.today, today],
              ] as const;
              return (
                <>
                  <p class="flex min-w-0 items-center gap-2 text-sm max-md:-mb-2">
                    <span class="w-5 shrink-0 text-right font-mono text-xs text-ink-2">{position}</span>
                    <span class="truncate">{name}</span>
                  </p>
                  <Steps name={name} points={points} scale={scale} />
                  <dl class="grid grid-cols-3 gap-x-4 max-md:mb-2 md:contents">
                    {figures.map(([label, price]) => (
                      <div class="md:text-right">
                        <dt class="text-sm text-ink-2 md:sr-only">{label}</dt>
                        <dd class={figureClass}>{price === null ? "–" : amount(price)}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              );
            })}
            <span class="max-md:hidden"></span>
            <svg width="100%" height="16" aria-hidden="true" class="block overflow-visible fill-ink-3 font-mono text-[11px]">
              <text y="12">{date(view, from)}</text>
              <text x="100%" y="12" text-anchor="end">
                {timeline.now}
              </text>
            </svg>
          </div>
          <p class="mt-3 text-sm text-ink-2">{text.basis(priceBasis(order.store, false, view.copy))}</p>
          <details class="mt-4 text-sm">
            <summary class={linkClass}>{timeline.table}</summary>
            <div class="mt-3 overflow-x-auto">
              <table class="w-full min-w-[520px] text-left">
                <thead class="text-ink-2">
                  <tr>
                    <th scope="col" class="py-2 pr-4 font-medium">
                      {text.columns.item}
                    </th>
                    <th scope="col" class="py-2 pr-4 font-medium">
                      {prices.date}
                    </th>
                    <th scope="col" class="py-2 pr-4 text-right font-medium">
                      {prices.before}
                    </th>
                    <th scope="col" class="py-2 text-right font-medium">
                      {prices.after}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {changed.flatMap(({ name, points }) =>
                    points.slice(1).map(({ at, price }, index) => (
                      <tr class="border-t">
                        <td class="py-2 pr-4">{name}</td>
                        <td class="py-2 pr-4 whitespace-nowrap">{date(view, at)}</td>
                        <td class={`py-2 pr-4 text-right ${figureClass}`}>{amount(points[index]?.price ?? price)}</td>
                        <td class={`py-2 text-right ${figureClass}`}>{amount(price)}</td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </section>
  );
}
