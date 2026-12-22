import type { Services } from "../services.js";

const CENTS = 100;

export function statusOf({ orders, schedule, outbox, version }: Services): Record<string, unknown> {
  const open = orders.list("open").map((order) => {
    const { ready, available, lines, totals, currency } = orders.summary(order);
    return {
      id: order.id,
      name: order.name,
      store: order.store,
      ready: ready === true,
      available,
      items: lines.length,
      total: (totals.gross ?? totals.net) / CENTS,
      vatIncluded: totals.gross !== null,
      currency,
    };
  });
  const stores = [...new Set(open.map(({ store }) => store))].map((store) => {
    const { lastReadAt, lastError } = schedule.state(store);
    return { store, lastReadAt: isoOrNull(lastReadAt), nextCheckAt: isoOrNull(schedule.nextAt(store, "timer")), problem: lastError };
  });
  return {
    version,
    openOrders: open.length,
    readyOrders: open.filter(({ ready }) => ready).length,
    unsentMessages: outbox.waiting().reduce((sum, { messages }) => sum + messages, 0),
    orders: open,
    stores,
  };
}

function isoOrNull(at: number | null): string | null {
  return at === null || at === 0 ? null : new Date(at).toISOString();
}
