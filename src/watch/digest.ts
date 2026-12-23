import { DAY, type Clock } from "../clock.js";
import { dayOf, timeOf } from "../i18n/index.js";
import type { Outbox } from "../notify/outbox.js";
import type { Orders } from "../orders/orders.js";
import type { Settings } from "../settings.js";
import { summaryAlert } from "./alerts.js";

export interface DigestOptions {
  orders: Orders;
  settings: Settings;
  outbox: Outbox;
  clock: Clock;
  timeZone?: string;
}

interface LocalMoment {
  day: string;
  time: string;
}

const written = ({ day, time }: LocalMoment): string => `${day} ${time}`;

function dayBefore(day: string): string {
  return dayOf(Date.parse(`${day}T00:00:00Z`) - DAY, "UTC");
}

function latest(time: string, now: LocalMoment): LocalMoment {
  return { day: time <= now.time ? now.day : dayBefore(now.day), time };
}

export class Digest {
  readonly #options: DigestOptions;
  #checkedAt: LocalMoment;

  constructor(options: DigestOptions) {
    this.#options = options;
    this.#checkedAt = this.#now();
  }

  check(): void {
    const { dailySummary, summaryAt, summaryAlsoAt } = this.#options.settings.values();
    const [previous, now] = [this.#checkedAt, this.#now()];
    this.#checkedAt = now;
    const times = [summaryAt, summaryAlsoAt].filter(Boolean);
    if (dailySummary && times.some((time) => written(latest(time, now)) > written(previous))) this.#send();
  }

  #send(): void {
    const { orders, settings, outbox } = this.#options;
    for (const order of orders.list("open")) {
      const summary = orders.summary(order);
      if (summary.lines.every(({ availability }) => availability === "unknown")) continue;
      outbox.add(orders.destinationIds(order.id), { ...summaryAlert(order, summary, settings.alertLocale()), path: `/orders/${order.id}` });
    }
  }

  #now(): LocalMoment {
    const { clock, timeZone } = this.#options;
    return { day: dayOf(clock.now(), timeZone), time: timeOf(clock.now(), timeZone) };
  }
}
