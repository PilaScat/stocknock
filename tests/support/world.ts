import { openDatabase, type Database } from "../../src/db/database.js";
import { createLogger } from "../../src/log.js";
import { Catalog } from "../../src/store/catalog.js";
import { StoreClient } from "../../src/store/client.js";
import { Pacer } from "../../src/store/pacer.js";
import { StoreReader } from "../../src/store/reader.js";
import { DEFAULT_INTERVAL_MS, RoundSchedule } from "../../src/store/schedule.js";
import { StoreSync } from "../../src/store/sync.js";
import { TaxRates } from "../../src/store/tax.js";
import { FakeClock } from "./fake-clock.js";
import { FakeStore } from "./fake-store.js";

export interface World {
  clock: FakeClock;
  store: FakeStore;
  db: Database;
  catalog: Catalog;
  schedule: RoundSchedule;
  sync: StoreSync;
  tax: TaxRates;
  lines: string[];
  restart(): World;
}

export function createWorld(options: { intervalMs?: number; from?: World } = {}): World {
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const clock = options.from?.clock ?? new FakeClock();
  const store = options.from?.store ?? new FakeStore(clock);
  const db = options.from?.db ?? openDatabase(":memory:");
  const lines: string[] = [];
  const log = createLogger({ secrets: () => [], sink: (line) => lines.push(line), now: () => clock.now() });
  const schedule = new RoundSchedule(db, clock, () => intervalMs);
  const client = new StoreClient({ pacer: new Pacer(clock), userAgent: "Stocknock/test", fetch: store.fetch });
  const reader = new StoreReader(client, schedule, clock);
  const catalog = new Catalog(db);
  const world: World = {
    clock,
    store,
    db,
    catalog,
    schedule,
    sync: new StoreSync({ catalog, schedule, reader, clock, log }),
    tax: new TaxRates({ db, reader, schedule, clock }),
    lines,
    restart: () => createWorld({ intervalMs, from: world }),
  };
  return world;
}
