import { openDatabase } from "../../src/db/database.js";
import type { Notifier } from "../../src/notify/apprise.js";
import type { Notification, SendResult } from "../../src/notify/message.js";
import type { ItemInput, OrderInput } from "../../src/orders/model.js";
import type { Order } from "../../src/orders/model.js";
import { createServices, type Services } from "../../src/services.js";
import type { StoreId } from "../../src/store/regions.js";
import type { RoundReport } from "../../src/store/sync.js";
import { FakeClock } from "./fake-clock.js";
import { FakePush } from "./fake-push.js";
import { FakeStore } from "./fake-store.js";

const NO_ANSWER: SendResult = { ok: false, kind: "silent", error: "Apprise did not answer: exit code 3" };

export class FakeNotifier implements Notifier {
  readonly sent: (Notification & { url: string })[] = [];
  failing = false;
  isSilent = false;

  check(url: string): Promise<SendResult> {
    if (this.isSilent) return Promise.resolve(NO_ANSWER);
    return Promise.resolve(url.startsWith("json://") ? { ok: true } : { ok: false, kind: "refused", error: "Apprise does not recognise this address" });
  }

  send(url: string, { title, body }: Notification): Promise<SendResult> {
    if (this.isSilent) return Promise.resolve(NO_ANSWER);
    if (this.failing) return Promise.resolve({ ok: false, kind: "refused", error: "connection refused" });
    this.sent.push({ url, title, body });
    return Promise.resolve({ ok: true });
  }
}

export interface World extends Services {
  clock: FakeClock;
  store: FakeStore;
  notifier: FakeNotifier;
  pushService: FakePush;
  lines: string[];
  restart(): World;
  next(store?: StoreId): Promise<RoundReport>;
  order(items: ItemInput[], input?: Partial<OrderInput>): Order;
}

export interface WorldOptions {
  version?: string;
  intervalMinutes?: number;
  from?: World;
}

export function createWorld({ version = "test", intervalMinutes, from }: WorldOptions = {}): World {
  const clock = from?.clock ?? new FakeClock();
  const store = from?.store ?? new FakeStore(clock);
  const notifier = from?.notifier ?? new FakeNotifier();
  const pushService = from?.pushService ?? new FakePush();
  const db = from?.db ?? openDatabase(":memory:");
  const lines: string[] = [];
  const services = createServices({ db, clock, notifier, version, fetch: (input, init) => (FakePush.isFor(input) ? pushService.fetch(input, init) : store.fetch(input, init)), sink: (line) => lines.push(line), timeZone: "Europe/Rome" });
  if (intervalMinutes !== undefined) services.settings.save({ intervalMinutes });
  const world: World = {
    ...services,
    clock,
    store,
    notifier,
    pushService,
    lines,
    restart: () => createWorld({ from: world }),
    next: (id = "eu") => {
      clock.time = Math.max(clock.now(), services.schedule.nextAt(id, "timer"));
      return services.watcher.check(id, "timer");
    },
    order: (items, input = {}) => services.orders.create({ name: "Office", store: "eu", vat: false, country: null, ...input }, items),
  };
  return world;
}
