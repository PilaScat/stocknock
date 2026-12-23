import { Access } from "./access/access.js";
import { Lockout } from "./access/lockout.js";
import { Passkeys } from "./access/passkeys.js";
import { MINUTE, type Clock } from "./clock.js";
import type { Database } from "./db/database.js";
import { createLogger, type Logger } from "./log.js";
import type { Notifier } from "./notify/apprise.js";
import { Destinations } from "./notify/destinations.js";
import { Outbox } from "./notify/outbox.js";
import { QuietHours } from "./notify/quiet.js";
import { WebPush } from "./notify/web-push.js";
import { Carts } from "./orders/carts.js";
import { Orders } from "./orders/orders.js";
import { SharedPages } from "./orders/shared-pages.js";
import { Settings } from "./settings.js";
import { Catalog } from "./store/catalog.js";
import { StoreClient } from "./store/client.js";
import { Pacer } from "./store/pacer.js";
import { StoreReader } from "./store/reader.js";
import { RoundSchedule } from "./store/schedule.js";
import { StoreSync } from "./store/sync.js";
import { TaxRates } from "./store/tax.js";
import { Updates } from "./updates.js";
import { Digest } from "./watch/digest.js";
import { OrderWatch } from "./watch/order-watch.js";
import { StoreSilence } from "./watch/store-silence.js";
import { Watcher } from "./watch/watcher.js";

export interface ServicesOptions {
  db: Database;
  clock: Clock;
  notifier: Notifier;
  version: string;
  fetch?: typeof fetch;
  sink?: (line: string) => void;
  timeZone?: string;
}

export interface Services {
  db: Database;
  clock: Clock;
  timeZone: string | undefined;
  access: Access;
  lockout: Lockout;
  passkeys: Passkeys;
  updates: Updates;
  version: string;
  settings: Settings;
  catalog: Catalog;
  schedule: RoundSchedule;
  sync: StoreSync;
  tax: TaxRates;
  orders: Orders;
  carts: Carts;
  sharedPages: SharedPages;
  push: WebPush;
  destinations: Destinations;
  quiet: QuietHours;
  outbox: Outbox;
  watcher: Watcher;
  log: Logger;
}

export function createServices(options: ServicesOptions): Services {
  const { db, clock, notifier, version, timeZone } = options;
  const settings = new Settings(db);
  const access = new Access(db, clock);
  const lockout = new Lockout(clock);
  const passkeys = new Passkeys(db, clock, access);
  const updates = new Updates({ settings, clock, version, fetch: options.fetch });
  const push = new WebPush({ settings, clock, fetch: options.fetch });
  const destinations = new Destinations({ db, notifier, push });
  const sharedPages = new SharedPages(db);
  const log = createLogger({ secrets: () => [settings.statusKey(), ...destinations.secrets(), ...sharedPages.secrets()], sink: options.sink, now: () => clock.now() });
  const schedule = new RoundSchedule(db, clock, () => settings.values().intervalMinutes * MINUTE);
  const client = new StoreClient({ pacer: new Pacer(clock), userAgent: `Stocknock/${version}`, fetch: options.fetch });
  const reader = new StoreReader(client, schedule, clock);
  const catalog = new Catalog(db);
  const sync = new StoreSync({ catalog, schedule, reader, clock, log });
  const tax = new TaxRates({ db, reader, schedule, clock });
  const orders = new Orders({ db, catalog, tax, clock });
  const carts = new Carts({ client, schedule, clock, log });
  const quiet = new QuietHours({ settings, clock, timeZone });
  const outbox = new Outbox({ db, destinations, quiet, clock, log });
  const watch = new OrderWatch({ db, orders, schedule, outbox, clock, locale: () => settings.alertLocale(), timeZone });
  const silence = new StoreSilence({ db, orders, schedule, settings, outbox, clock, timeZone });
  const digest = new Digest({ orders, settings, outbox, clock, timeZone });
  const watcher = new Watcher({ orders, sync, schedule, tax, watch, silence, digest, outbox, clock, log });
  return { db, clock, timeZone, access, lockout, passkeys, updates, version, settings, catalog, schedule, sync, tax, orders, carts, sharedPages, push, destinations, quiet, outbox, watcher, log };
}
