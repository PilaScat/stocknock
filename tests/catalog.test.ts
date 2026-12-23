import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { DAY, MINUTE, systemClock } from "../src/clock.js";
import { openDatabase, schemaVersion, transaction } from "../src/db/database.js";
import { MIGRATIONS } from "../src/db/migrations.js";
import { createLogger } from "../src/log.js";
import { parseProductPage, parseTaxRate, redirectIn } from "../src/store/pages.js";
import { STORE_STATUSES, isPreorderOpen, isPurchasable } from "../src/store/status.js";
import { rawProduct } from "./support/fake-store.js";
import { createWorld, type World } from "./support/world.js";

describe("catalogue", () => {
  let world: World;

  beforeEach(async () => {
    world = createWorld();
    await world.sync.round("eu", [], "timer");
  });

  it("keeps price, surcharge, colour and restock date of each variant", () => {
    expect(world.catalog.find("eu", "GATE-ONE-EU")).toMatchObject({ price: 44_900, surcharge: 4_500, currency: "EUR", variant: null, quantityDiscount: false });
    expect(world.catalog.find("eu", "EYE-T-W")).toMatchObject({ variant: "White", status: "SoldOut", restockOn: "2026-12-31", surcharge: 0 });
    expect(world.catalog.find("eu", "PATCH-100%")).toMatchObject({ quantityDiscount: true });
    expect(world.catalog.find("uk", "GATE-ONE-EU")).toBeNull();
  });

  it("searches by words in any order, by SKU and with special characters", () => {
    const skus = (query: string) => world.catalog.search("eu", query).map(({ sku }) => sku);
    expect(skus("turret eye")).toEqual(["EYE-T-B", "EYE-T-W"]);
    expect(skus("eye black")).toEqual(["EYE-T-B"]);
    expect(skus("eye-t-w")).toEqual(["EYE-T-W"]);
    expect(skus("100%")).toEqual(["PATCH-100%"]);
    expect(skus("0%0")).toEqual([]);
    expect(skus("   ")).toEqual([]);
    expect(world.catalog.search("eu", "filler", 2)).toHaveLength(2);
  });

  it("hides from the search what the store removed", () => {
    world.catalog.markUnlisted("eu", "EYE-T-B", world.clock.now());
    expect(world.catalog.search("eu", "eye turret").map(({ sku }) => sku)).toEqual(["EYE-T-W"]);
  });

  it("forgets the etag when the parser changes", () => {
    expect(world.catalog.etag("eu", "category/all-wifi")).not.toBeNull();
    world.db.exec("UPDATE pages SET parser = 0");
    expect(world.catalog.etag("eu", "category/all-wifi")).toBeNull();
  });
});

describe("page parsing", () => {
  const variant = { sku: "A-1" };
  const page = (changes: Record<string, unknown>) => {
    const product = rawProduct({ slug: "a", title: "A", category: null, variants: [variant] });
    const [raw] = product.variants as Record<string, unknown>[];
    return { pageProps: { collection: { products: [{ ...product, variants: [{ ...raw, ...changes }] }] } } };
  };

  it("reads a missing or zero price as no price", () => {
    expect(parseProductPage(page({ displayPrice: null }))[0]).toMatchObject({ price: null, currency: null, surcharge: 0 });
    expect(parseProductPage(page({ displayPrice: { amount: 0, currency: "EUR" } }))[0]).toMatchObject({ price: null, currency: "EUR" });
  });

  it("copes with the fields the store leaves out", () => {
    const { displayPriceWithSurcharges: _a, optionValueIds: _b, campaignDiscounts: _c, displaySku: _d, ...bare } = (
      rawProduct({ slug: "a", title: "A", category: null, variants: [variant] }).variants as Record<string, unknown>[]
    )[0] ?? {};
    const body = { pageProps: { collection: { products: [{ slug: "a", title: "A", variants: [{ ...bare, bundleDiscounts: [{}] }] }] } } };
    expect(parseProductPage(body)[0]).toMatchObject({ displaySku: "A-1", imageUrl: null, variant: null, surcharge: 0, quantityDiscount: false });
  });

  it("ignores an option value it cannot name and a surcharge below the price", () => {
    const [entry] = parseProductPage(page({ optionValueIds: ["unknown"], displayPriceWithSurcharges: { amount: 1, currency: "EUR" } }));
    expect(entry).toMatchObject({ variant: null, surcharge: 0 });
  });

  it("rejects the whole page for one bad variant, so nothing looks removed", () => {
    expect(() => parseProductPage(page({ status: null }))).toThrow("Unexpected page format");
    expect(() => parseProductPage(page({ status: "Teleporting" }))).toThrow("Unexpected page format");
    expect(() => parseProductPage(page({ restockEtaAt: "soon" }))).toThrow("not a date");
    expect(() => parseProductPage("nonsense")).toThrow("Unexpected page format at");
  });

  it("recognises the redirect of the store inside a normal answer", () => {
    expect(redirectIn({ pageProps: { __N_REDIRECT: "/eu/en", __N_REDIRECT_STATUS: 307 } })).toBe("/eu/en");
    expect(redirectIn({ pageProps: {} })).toBeNull();
  });

  it("does not accept the tax rate of another country", () => {
    const body = { pageProps: { countryTaxRate: { countryCode: "AT", rate: 0.2 } } };
    expect(parseTaxRate(body, "AT")).toBe(0.2);
    expect(() => parseTaxRate(body, "IT")).toThrow("answered for AT");
    expect(() => parseTaxRate({ pageProps: { countryTaxRate: null } }, "IT")).toThrow("answered for none");
  });
});

describe("statuses", () => {
  it("counts only what can be ordered now", () => {
    expect(STORE_STATUSES.filter(isPurchasable)).toEqual(["Available", "Backorder"]);
    expect(STORE_STATUSES.filter(isPreorderOpen)).toEqual(["PreOrderRegister", "PreOrderUnlock"]);
  });
});

describe("tax rates", () => {
  it("asks the store once a day for the country of the order", async () => {
    const world = createWorld();
    expect(world.tax.cached("eu", "IT")).toBeNull();
    expect(await world.tax.refresh("eu", "IT")).toBe(0.22);
    expect(await world.tax.refresh("eu", "IT")).toBe(0.22);
    expect(world.store.requests.filter(({ headers }) => headers.get("cookie") === "eu_pref_country=IT")).toHaveLength(1);
    expect(world.tax.cached("eu", "IT")).toBe(0.22);
  });

  it("asks nothing for stores without a rate or for foreign countries", async () => {
    const world = createWorld();
    expect(await world.tax.refresh("us", "US")).toBeNull();
    expect(await world.tax.refresh("eu", "BR")).toBeNull();
    expect(world.store.requests).toEqual([]);
  });

  it("keeps the last rate when the store refuses, and stays away while it does", async () => {
    const world = createWorld();
    await world.tax.refresh("eu", "IT");
    world.clock.advance(25 * 3_600_000);
    world.store.refuse = { status: 429 };
    expect(await world.tax.refresh("eu", "IT")).toBe(0.22);
    const asked = world.store.requests.length;
    expect(await world.tax.refresh("eu", "IT")).toBe(0.22);
    expect(await world.tax.refresh("eu", "DE")).toBeNull();
    expect(world.store.requests).toHaveLength(asked);
  });

  it("gives no rate when the store answers for another country or is offline", async () => {
    const world = createWorld();
    expect(await world.tax.refresh("eu", "FR")).toBeNull();
    world.store.offline = true;
    expect(await world.tax.refresh("eu", "IT")).toBeNull();
    world.db.exec("DROP TABLE store_state");
    await expect(world.tax.refresh("uk", "GB")).rejects.toThrow("no such table");
  });
});

describe("price history", () => {
  const recorded = (world: World, sku: string) => world.catalog.priceHistory("eu", sku).map(({ price }) => price);
  const read = async (world: World) => {
    world.clock.advance(DAY);
    await world.sync.round("eu", [], "timer");
  };

  it("keeps the unit price with the surcharge, only when it changes", async () => {
    const world = createWorld();
    await world.sync.round("eu", [], "timer");
    const [first] = world.catalog.priceHistory("eu", "GATE-ONE-EU");
    expect(first?.price).toBe(49_400);
    await read(world);
    Object.assign(world.store.variant("GATE-ONE-EU"), { status: "SoldOut" });
    await read(world);
    expect(recorded(world, "GATE-ONE-EU")).toEqual([49_400]);
    Object.assign(world.store.variant("GATE-ONE-EU"), { withSurcharges: 47_000 });
    await read(world);
    Object.assign(world.store.variant("GATE-ONE-EU"), { price: 47_000 });
    await read(world);
    Object.assign(world.store.variant("GATE-ONE-EU"), { price: 44_900, withSurcharges: 49_400 });
    await read(world);
    expect(recorded(world, "GATE-ONE-EU")).toEqual([49_400, 47_000, 49_400]);
  });

  it("does not record a page without a price", async () => {
    const world = createWorld();
    Object.assign(world.store.variant("DOOR-S-EU"), { price: 0 });
    await world.sync.round("eu", [], "timer");
    expect(recorded(world, "DOOR-S-EU")).toEqual([]);
    Object.assign(world.store.variant("DOOR-S-EU"), { price: 3_500 });
    await read(world);
    Object.assign(world.store.variant("DOOR-S-EU"), { price: 0 });
    await read(world);
    Object.assign(world.store.variant("DOOR-S-EU"), { price: 3_500 });
    await read(world);
    expect(recorded(world, "DOOR-S-EU")).toEqual([3_500]);
  });

  it("starts from the prices already in the database, where there is one", async () => {
    const old = openDatabase(":memory:", MIGRATIONS.slice(0, 5));
    const insert = old.prepare(
      "INSERT INTO catalog (store, sku, display_sku, product_slug, variant_slug, title, currency, price, surcharge, status, seen_at, search_text) VALUES ('eu', ?, '', '', '', '', 'EUR', ?, ?, 'Available', 0, '')",
    );
    insert.run("GATE-ONE-EU", 40_000, 4_500);
    insert.run("NO-PRICE", null, 0);
    old.exec(MIGRATIONS[5] ?? "");
    const rows = old.prepare("SELECT sku, at, price FROM price_history").all();
    expect(rows).toHaveLength(1);
    expect({ ...rows[0] }).toEqual({ sku: "GATE-ONE-EU", price: 44_500, at: expect.any(Number) as number });
    expect(Math.abs(Number(rows[0]?.at) - Date.now())).toBeLessThan(MINUTE);
    old.exec(MIGRATIONS[6] ?? "");
    const world = createWorld({ from: { ...createWorld(), db: old } });
    world.clock.time = Date.now() + DAY;
    await world.sync.round("eu", [], "timer");
    expect(recorded(world, "GATE-ONE-EU")).toEqual([44_500, 49_400]);
  });
});

describe("database", () => {
  it("keeps the data across restarts and applies each migration once", () => {
    const dir = mkdtempSync(join(tmpdir(), "stocknock-"));
    const path = join(dir, "test.db");
    try {
      const first = openDatabase(path, ["CREATE TABLE a (x INTEGER)"]);
      first.exec("INSERT INTO a VALUES (1)");
      first.close();
      const second = openDatabase(path, ["CREATE TABLE a (x INTEGER)", "ALTER TABLE a ADD COLUMN y INTEGER"]);
      expect(schemaVersion(second)).toBe(2);
      expect({ ...second.prepare("SELECT x, y FROM a").get() }).toEqual({ x: 1, y: null });
      second.close();
      expect(() => openDatabase(path, [])).toThrow("use a newer image");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("opens a database of the first release with its orders", () => {
    const dir = mkdtempSync(join(tmpdir(), "stocknock-"));
    const path = join(dir, "test.db");
    try {
      const old = openDatabase(path, MIGRATIONS.slice(0, 3));
      old.exec("INSERT INTO orders (name, store, vat, alerts, created_at) VALUES ('Office', 'eu', 0, '{}', 0)");
      old.close();
      const db = openDatabase(path);
      expect(schemaVersion(db)).toBe(MIGRATIONS.length);
      expect({ ...db.prepare("SELECT id, name, part_of FROM orders").get() }).toEqual({ id: 1, name: "Office", part_of: null });
      db.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("undoes a transaction that fails", () => {
    const db = openDatabase(":memory:", ["CREATE TABLE a (x INTEGER)"]);
    expect(() =>
      transaction(db, () => {
        db.exec("INSERT INTO a VALUES (1)");
        throw new Error("stop");
      }),
    ).toThrow("stop");
    expect(db.prepare("SELECT count(*) AS n FROM a").get()?.n).toBe(0);
  });
});

describe("log and clock", () => {
  it("hides secrets at any depth", () => {
    const lines: string[] = [];
    const log = createLogger({ secrets: () => ["", "hush"], sink: (line) => lines.push(line), now: () => 0 });
    log.info("say hush", { list: ["hush"], nested: { error: new Error("hush now") }, count: 1 });
    log.warn("plain");
    log.error("plain");
    expect(lines.join("")).not.toContain("hush");
    expect(lines.map((line) => (JSON.parse(line) as { level: string }).level)).toEqual(["info", "warn", "error"]);
  });

  it("uses the real time outside the tests", async () => {
    const before = systemClock.now();
    await systemClock.sleep(5);
    expect(systemClock.now()).toBeGreaterThanOrEqual(before);
    expect(systemClock.random()).toBeLessThan(1);
  });
});
