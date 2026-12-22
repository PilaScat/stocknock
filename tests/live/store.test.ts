import { describe, it } from "vitest";
import { MINUTE, systemClock, type Clock } from "../../src/clock.js";
import { openDatabase } from "../../src/db/database.js";
import { createLogger } from "../../src/log.js";
import { Catalog } from "../../src/store/catalog.js";
import { StoreClient } from "../../src/store/client.js";
import { Pacer } from "../../src/store/pacer.js";
import { StoreReader } from "../../src/store/reader.js";
import { CATEGORY_PATHS, REGIONS, isStoreId } from "../../src/store/regions.js";
import { DEFAULT_INTERVAL_MS, RoundSchedule } from "../../src/store/schedule.js";
import { isKnownStatus } from "../../src/store/status.js";
import { StoreSync } from "../../src/store/sync.js";
import { TaxRates } from "../../src/store/tax.js";

const FEWEST_SKUS = 600;
const TAX_CHECKS = { eu: "IT", uk: "GB" } as const;

function liveStore() {
  let skipped = 0;
  const clock: Clock = { ...systemClock, now: () => systemClock.now() + skipped };
  const db = openDatabase(":memory:");
  const catalog = new Catalog(db);
  const schedule = new RoundSchedule(db, clock, () => DEFAULT_INTERVAL_MS);
  const client = new StoreClient({ pacer: new Pacer(clock), userAgent: "Stocknock/live-test" });
  const reader = new StoreReader(client, schedule, clock);
  const log = createLogger({ secrets: () => [], sink: () => undefined, now: () => clock.now() });
  return {
    db,
    catalog,
    sync: new StoreSync({ catalog, schedule, reader, clock, log }),
    tax: new TaxRates({ db, reader, schedule, clock }),
    skip: (ms: number) => (skipped += ms),
  };
}

describe.concurrent("the real store", () => {
  it.for(Object.keys(REGIONS).filter(isStoreId))("%s still answers in the format the app reads", async (store, { expect: check }) => {
    const { db, catalog, sync, tax, skip } = liveStore();
    check(await sync.round(store, [], "timer")).toEqual({ outcome: "read", fresh: CATEGORY_PATHS.length, unchanged: 0 });
    const rows = db.prepare("SELECT sku, status FROM catalog WHERE store = ?").all(store);
    check(rows.length).toBeGreaterThan(FEWEST_SKUS);
    check(rows.filter(({ status }) => !isKnownStatus(String(status)))).toEqual([]);

    const tracked = rows.map(({ sku }) => String(sku));
    skip(20 * MINUTE);
    const second = await sync.round(store, tracked, "timer");
    check(second.outcome).toBe("read");
    check(second).toMatchObject({ fresh: 0, unchanged: catalog.pagesFor(store, tracked).length });

    const country = store in TAX_CHECKS ? TAX_CHECKS[store as keyof typeof TAX_CHECKS] : null;
    if (country) check(await tax.refresh(store, country)).toBeGreaterThan(0);
  });
});

