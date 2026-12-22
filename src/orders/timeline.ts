import type { HistoryPoint } from "../store/catalog.js";
import { isPurchasable } from "../store/status.js";

export type SpanState = "available" | "missing" | "unknown";

export interface Span {
  from: number;
  to: number;
  state: SpanState;
}

export function spansOf(histories: readonly HistoryPoint[][], from: number, to: number): Span[] {
  const changes = histories.flat().flatMap(({ at }) => (at > from && at < to ? [at] : []));
  const starts = [from, ...new Set(changes.sort((a, b) => a - b))];
  const spans: Span[] = [];
  for (const [index, start] of starts.entries()) {
    const span: Span = { from: start, to: starts[index + 1] ?? to, state: stateAt(histories, start) };
    const last = spans.at(-1);
    if (last?.state === span.state) last.to = span.to;
    else spans.push(span);
  }
  return spans;
}

function stateAt(histories: readonly HistoryPoint[][], at: number): SpanState {
  const statuses = histories.flatMap((history) => history.findLast((point) => point.at <= at)?.status ?? []);
  if (statuses.length === 0) return "unknown";
  return statuses.some(isPurchasable) ? "available" : "missing";
}
