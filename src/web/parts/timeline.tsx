import { DAY } from "../../clock.js";
import { formatShortDay } from "../../i18n/index.js";
import { lineName } from "../../orders/labels.js";
import type { Line } from "../../orders/summary.js";
import { spansOf, type Span } from "../../orders/timeline.js";
import type { Catalog } from "../../store/catalog.js";
import type { StoreId } from "../../store/regions.js";
import { linkClass } from "../components.js";
import { moment, type View } from "../view.js";

const DAYS = 30;
const WEEKS = [28, 21, 14, 7];
const HEIGHT = 24;
const BAR = 12;

export function Timeline({ lines, store, catalog, view }: { lines: readonly Line[]; store: StoreId; catalog: Catalog; view: View }) {
  const { timeline } = view.copy.ui;
  const from = view.now - DAYS * DAY;
  const at = (time: number) => `${(((time - from) / (view.now - from)) * 100).toFixed(3)}%`;
  const width = (span: Span) => `${(((span.to - span.from) / (view.now - from)) * 100).toFixed(3)}%`;
  const end = (time: number) => (time === view.now ? timeline.now : moment(view, time));
  const rows = lines.map((line, index) => ({
    line,
    position: index + 1,
    spans: spansOf(
      line.choices.map(({ sku }) => catalog.history(store, sku)),
      from,
      view.now,
    ),
  }));
  return (
    <section class="rounded-xl border bg-card p-4 md:p-6">
      <div class="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 class="text-lg font-medium">{timeline.title}</h2>
        <ul class="flex flex-wrap gap-x-6 gap-y-1 text-sm text-ink-2">
          {(["available", "missing"] as const).map((state) => (
            <li class="flex items-center gap-2">
              <svg width="20" height="12" aria-hidden="true">
                {state === "available" ? <rect class="span-available" width="20" height="12" rx="2" /> : <rect class="span-missing" y="5" width="20" height="2" />}
              </svg>
              {timeline[state]}
            </li>
          ))}
        </ul>
      </div>
      <div class="mt-5 grid grid-cols-1 gap-y-3 md:grid-cols-[minmax(0,320px)_minmax(0,1fr)] md:gap-x-6 md:gap-y-1">
        {rows.map(({ line, position, spans }) => (
          <>
            <p class="flex min-w-0 items-center gap-2 text-sm max-md:-mb-2">
              <span class="w-5 shrink-0 text-right font-mono text-xs text-ink-2">{position}</span>
              <span class="truncate">{lineName(line)}</span>
            </p>
            <svg width="100%" height={HEIGHT} role="img" aria-label={lineName(line)} class="block">
              {WEEKS.map((days) => (
                <line class="span-grid" x1={at(view.now - days * DAY)} x2={at(view.now - days * DAY)} y1="0" y2={HEIGHT} />
              ))}
              {spans.map((span) =>
                span.state === "available" ? (
                  <rect class="span-available" x={at(span.from)} width={width(span)} y={(HEIGHT - BAR) / 2} height={BAR} rx="2" />
                ) : span.state === "missing" ? (
                  <rect class="span-missing" x={at(span.from)} width={width(span)} y={HEIGHT / 2 - 1} height="2" />
                ) : null,
              )}
              {spans.map((span) => (
                <rect class="span-hit" x={at(span.from)} width={width(span)} y="0" height={HEIGHT} data-tip={timeline.span(timeline[span.state], moment(view, span.from), end(span.to))} />
              ))}
            </svg>
          </>
        ))}
        <span class="max-md:hidden"></span>
        <svg width="100%" height="16" aria-hidden="true" class="block overflow-visible fill-ink-3 font-mono text-[11px]">
          {WEEKS.map((days) => (
            <text x={at(view.now - days * DAY)} y="12" text-anchor="middle">
              {formatShortDay(view.now - days * DAY, view.locale, view.timeZone)}
            </text>
          ))}
          <text x="100%" y="12" text-anchor="end">
            {timeline.now}
          </text>
        </svg>
      </div>
      <details class="mt-4 text-sm">
        <summary class={linkClass}>{timeline.table}</summary>
        <div class="mt-3 overflow-x-auto">
          <table class="w-full min-w-[520px] text-left">
            <thead class="text-ink-2">
              <tr>
                <th scope="col" class="py-2 pr-4 font-medium">
                  {view.copy.ui.order.columns.item}
                </th>
                <th scope="col" class="py-2 pr-4 font-medium">
                  {timeline.state}
                </th>
                <th scope="col" class="py-2 pr-4 font-medium">
                  {timeline.from}
                </th>
                <th scope="col" class="py-2 font-medium">
                  {timeline.to}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.flatMap(({ line, spans }) =>
                spans.map((span) => (
                  <tr class="border-t">
                    <td class="py-2 pr-4">{lineName(line)}</td>
                    <td class="py-2 pr-4">{timeline[span.state]}</td>
                    <td class="py-2 pr-4 whitespace-nowrap">{moment(view, span.from)}</td>
                    <td class="py-2 whitespace-nowrap">{end(span.to)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
