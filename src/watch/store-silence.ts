import { HOUR, type Clock } from "../clock.js";
import { transaction, type Database } from "../db/database.js";
import { copyFor, formatMoment } from "../i18n/index.js";
import type { Notification } from "../notify/message.js";
import type { Outbox } from "../notify/outbox.js";
import type { Order } from "../orders/model.js";
import type { Orders } from "../orders/orders.js";
import type { Settings } from "../settings.js";
import { STORE_IDS, type StoreId } from "../store/regions.js";
import type { RoundSchedule, StoreState } from "../store/schedule.js";

const FEWEST_FAILED_ROUNDS = 2;

export interface StoreSilenceOptions {
  db: Database;
  orders: Orders;
  schedule: RoundSchedule;
  settings: Settings;
  outbox: Outbox;
  clock: Clock;
  timeZone?: string;
}

export class StoreSilence {
  readonly #options: StoreSilenceOptions;
  readonly #startedAt: number;

  constructor(options: StoreSilenceOptions) {
    this.#options = options;
    this.#startedAt = options.clock.now();
  }

  check(): void {
    const { orders, schedule, settings } = this.#options;
    const { storeAlert, storeAlertHours } = settings.values();
    for (const store of STORE_IDS) {
      const open = storeAlert ? orders.openIn(store) : [];
      if (open.some(({ items }) => items.length > 0)) this.#compare(store, open, storeAlertHours * HOUR);
      else schedule.forgetFailures(store);
    }
  }

  #compare(store: StoreId, open: readonly Order[], longest: number): void {
    const now = this.#options.clock.now();
    const state = this.#options.schedule.state(store);
    const { failingSince, failedRounds, toldAt } = state;
    if (failingSince === null) {
      if (toldAt !== null) this.#tell(store, open, this.#backMessage(store, now), null);
      return;
    }
    const isLong = failedRounds >= FEWEST_FAILED_ROUNDS && now - Math.max(failingSince, this.#startedAt) >= longest;
    if (isLong && toldAt === null) this.#tell(store, open, this.#lostMessage(store, state, failingSince, now), now);
  }

  #tell(store: StoreId, open: readonly Order[], message: Notification, toldAt: number | null): void {
    const { db, orders, outbox, schedule } = this.#options;
    const destinationIds = new Set(open.flatMap(({ id }) => orders.destinationIds(id)));
    if (destinationIds.size === 0 && toldAt !== null) return;
    transaction(db, () => {
      outbox.add([...destinationIds], message);
      schedule.told(store, toldAt);
    });
  }

  #lostMessage(store: StoreId, { problem }: StoreState, since: number, now: number): Notification {
    const { copy, moment } = this.#words(now);
    const reason = problem === null ? [] : [copy.ui.store.problems[problem]];
    return { title: copy.storeAlerts.lost(copy.stores[store]), body: [copy.storeAlerts.since(moment(since)), ...reason].join("\n") };
  }

  #backMessage(store: StoreId, now: number): Notification {
    const { copy, moment } = this.#words(now);
    return { title: copy.storeAlerts.back(copy.stores[store]), body: copy.storeAlerts.regular(moment(now)) };
  }

  #words(now: number) {
    const { settings, timeZone } = this.#options;
    const locale = settings.alertLocale();
    return { copy: copyFor(locale), moment: (at: number) => formatMoment(at, now, locale, timeZone) };
  }
}
