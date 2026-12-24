import { beforeEach, describe, expect, it } from "vitest";
import { exportOrders, importOrders } from "../src/orders/transfer.js";
import { readPasted } from "../src/orders/paste.js";
import { defaultSharedPrices, shareMessage, sharedPricesFor, type SharedPrices } from "../src/orders/share.js";
import type { Order } from "../src/orders/model.js";
import { vatOf } from "../src/orders/summary.js";
import { createWorld, type World } from "./support/world.js";

const one = (sku: string, multiplier = 1) => ({ choices: [{ sku, multiplier }] });
const ITALY = { vat: true, country: "IT" };

let world: World;

beforeEach(async () => {
  world = createWorld();
  await world.sync.round("eu", [], "timer");
  await world.tax.refresh("eu", "IT");
});

describe("orders", () => {
  it("adds up base, surcharge and VAT of the whole order", () => {
    const order = world.order([{ ...one("GATE-ONE-EU"), quantity: 2 }, { ...one("DOOR-S-EU"), quantity: 3 }], ITALY);
    expect(world.orders.summary(order).totals).toEqual({ base: 100_300, surcharge: 9_000, net: 109_300, vat: 24_046, gross: 133_346, unpriced: 0 });
    const without = world.orders.update(order.id, { vat: false });
    expect(world.orders.summary(without)).toMatchObject({ taxRate: 0.22, totals: { vat: null, gross: null, net: 109_300 } });
  });

  it("rounds VAT to the cent without binary errors", () => {
    expect([vatOf(123_400, 0.22), vatOf(550, 0.255), vatOf(1, 0.5), vatOf(105, 0.1)]).toEqual([27_148, 140, 1, 11]);
  });

  it("is ready when every required item has one accepted variant in stock", () => {
    const { id } = world.order([one("DOOR-S-EU"), one("EYE-T-W")]);
    expect(world.orders.summary(world.orders.get(id))).toMatchObject({ ready: false, available: 1 });
    const [, turret] = world.orders.get(id).items;
    world.orders.updateItem(id, turret?.id ?? 0, { choices: [{ sku: "EYE-T-W" }, { sku: "EYE-T-B" }] });
    const summary = world.orders.summary(world.orders.get(id));
    expect(summary.ready).toBe(true);
    expect(summary.lines[1]).toMatchObject({ pick: { sku: "EYE-T-B" }, restockOn: null });
  });

  it("does not wait for optional items", () => {
    expect(world.orders.summary(world.order([one("DOOR-S-EU"), { ...one("EYE-T-W"), optional: true }])).ready).toBe(true);
    expect(world.orders.summary(world.order([{ ...one("DOOR-S-EU"), optional: true }])).ready).toBeNull();
    expect(world.orders.summary(world.order([])).ready).toBeNull();
  });

  it("counts the pieces of a variant that replaces a pack", () => {
    const order = world.order([{ quantity: 2, choices: [{ sku: "EYE-T-W" }, { sku: "DOOR-S-EU", multiplier: 3 }] }]);
    expect(world.orders.summary(order).lines[0]).toMatchObject({ pick: { sku: "DOOR-S-EU", pieces: 6 }, base: 21_000 });
  });

  it("uses the first choice while none is in stock, with the earliest return", () => {
    Object.assign(world.store.variant("EYE-T-B"), { status: "ComingSoon", restock: "2026-12-30" });
    return world.next().then(async () => {
      world.order([one("EYE-T-B")]);
      await world.next();
      const line = world.orders.summary(world.order([{ choices: [{ sku: "EYE-T-W" }, { sku: "EYE-T-B" }] }])).lines[0];
      expect(line).toMatchObject({ pick: { sku: "EYE-T-W" }, availability: "missing", restockOn: "2026-12-30" });
    });
  });

  it("keeps an unknown SKU without calling it sold out", () => {
    const summary = world.orders.summary(world.order([one("NOT-THERE"), one("DOOR-S-EU")]));
    expect(summary).toMatchObject({ ready: null, totals: { net: 3_500, unpriced: 1 } });
    expect(summary.lines[0]?.availability).toBe("unknown");
  });

  it("freezes prices and availability when bought, and follows the store again when reopened", async () => {
    const { id } = world.order([one("DOOR-S-EU")], ITALY);
    expect(() => world.orders.archive(id)).toThrow("Only a purchased order");
    expect(() => world.orders.reopen(id)).toThrow("already open");
    world.orders.purchase(id);
    Object.assign(world.store.variant("DOOR-S-EU"), { price: 9_900, status: "SoldOut" });
    world.order([one("DOOR-S-EU")]);
    await world.next();
    expect(world.orders.summary(world.orders.get(id))).toMatchObject({ ready: true, totals: { gross: 4_270 } });
    expect(() => world.orders.addItems(id, [one("EYE-T-B")])).toThrow("Only an open order can change");
    expect(world.orders.archive(id).state).toBe("archived");
    expect(world.orders.list("archived")).toHaveLength(1);
    expect(world.orders.reopen(id)).toMatchObject({ state: "open", purchase: null });
    expect(world.orders.summary(world.orders.get(id))).toMatchObject({ ready: false, totals: { net: 9_900 } });
  });

  it("is bought in several goes, and the rest goes on by itself", async () => {
    await world.destinations.add({ name: "Phone", url: "json://phone.test" });
    const { id, items } = world.order([{ ...one("DOOR-S-EU"), quantity: 3 }, one("EYE-T-W"), one("EYE-T-B")], ITALY);
    const [sensors, white, black] = items.map((item) => item.id);
    if (sensors === undefined || white === undefined || black === undefined) throw new Error("Three items expected");
    const skus = (orderId: number) => world.orders.get(orderId).items.map(({ quantity, choices }) => `${quantity} ${choices[0]?.sku}`);

    const first = world.orders.purchase(id, new Map([[sensors, 2], [black, 1]]));
    expect(first).toMatchObject({ name: "Office", state: "purchased", partOf: id, vat: true, country: "IT" });
    expect(skus(first.id).sort()).toEqual(["1 EYE-T-B", "2 DOOR-S-EU"]);
    expect(skus(id)).toEqual(["1 DOOR-S-EU", "1 EYE-T-W"]);
    expect(world.orders.get(id)).toMatchObject({ state: "open", partOf: null });
    expect(world.orders.destinationIds(first.id)).toEqual(world.orders.destinationIds(id));

    Object.assign(world.store.variant("EYE-T-W"), { status: "Available", restock: undefined });
    await world.next();
    expect(world.notifier.sent.map(({ title }) => title)).toEqual(["Office: everything is available"]);

    world.orders.update(id, { name: "Workshop" });
    expect(world.orders.parts(id).map(({ name }) => name)).toEqual(["Workshop"]);
    expect(world.orders.purchase(id)).toMatchObject({ id, state: "purchased", partOf: null });
    expect(world.orders.openWholeOf(world.orders.get(first.id))).toBeNull();
    expect(world.orders.reopen(first.id)).toMatchObject({ id: first.id, state: "open", partOf: null });
    expect(world.orders.parts(id)).toEqual([]);
  });

  it("takes back the items of a purchase made by mistake", () => {
    const { id, items } = world.order([{ ...one("DOOR-S-EU"), quantity: 3 }, one("EYE-T-B"), { ...one("DOOR-S-EU"), optional: true }]);
    const [sensors = 0, turret = 0, spare = 0] = items.map((item) => item.id);
    const part = world.orders.purchase(id, new Map([[sensors, 1], [turret, 1], [spare, 1]]));
    expect(world.orders.get(id).items).toEqual([{ ...items[0], quantity: 2 }]);
    expect(world.orders.reopen(part.id)).toMatchObject({ id, state: "open", items });
    expect(() => world.orders.get(part.id)).toThrow("No order");
  });

  it("buys no more than what is in the order, and something at least", () => {
    const { id, items } = world.order([one("DOOR-S-EU"), one("EYE-T-B")]);
    const buy = (quantity: number) => () => world.orders.purchase(id, new Map([[items[0]?.id ?? 0, quantity]]));
    for (const quantity of [2, -1, 0.5, Number.NaN]) expect(buy(quantity), String(quantity)).toThrow();
    expect(buy(0)).toThrow("No item was bought");
    expect(world.orders.list()).toEqual([world.orders.get(id)]);
    expect(world.orders.get(id).items).toEqual(items);
  });

  it("keeps what was bought when the rest is deleted", () => {
    const { id, items } = world.order([one("DOOR-S-EU"), one("EYE-T-B")]);
    const part = world.orders.purchase(id, new Map([[items[0]?.id ?? 0, 1]]));
    world.orders.remove(id);
    expect(world.orders.list()).toEqual([{ ...part, partOf: null }]);
  });

  it("refuses what does not belong to the store or to the order", () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    expect(() => world.order([], { vat: true })).toThrow("no VAT rate");
    expect(() => world.order([], { store: "us", ...ITALY })).toThrow("no VAT rate");
    expect(() => world.order([], { name: "  " })).toThrow();
    expect(() => world.orders.get(99)).toThrow("No order 99");
    expect(() => world.orders.removeItem(id, 99)).toThrow("No item 99");
    expect(() => world.orders.addItems(id, [{ choices: [{ sku: "A" }, { sku: "A" }] }])).toThrow("twice");
    expect(() => world.orders.addItems(id, [{ choices: [] }])).toThrow();
    expect(() => world.orders.addItems(id, [{ ...one("A"), quantity: 0 }])).toThrow();
    expect(() => world.order(Array.from({ length: 301 }, () => one("DOOR-S-EU")))).toThrow("up to 300 items");
    expect(world.orders.list()).toHaveLength(1);
  });

  it("deletes an order in any state with all it holds, and leaves the others", async () => {
    await world.destinations.add({ name: "Phone", url: "json://phone.test" });
    const kept = world.order([one("DOOR-S-EU")], { name: "Kept" });
    const bought = world.order([one("EYE-T-B")]);
    world.orders.purchase(bought.id);
    for (const { id } of [bought, world.order([one("EYE-T-W"), one("GATE-ONE-EU")])]) world.orders.remove(id);
    expect(world.orders.list()).toEqual([kept]);
    const rows = (table: string) => world.db.prepare(`SELECT count(*) AS n FROM ${table}`).get()?.n;
    expect(["order_items", "item_choices", "order_destinations", "destinations"].map(rows)).toEqual([1, 1, 1, 1]);
    expect(() => world.orders.remove(bought.id)).toThrow(`No order ${bought.id}`);
    expect(world.order([]).id).toBeGreaterThan(bought.id + 1);
  });

  it("removes one item and leaves the others", () => {
    const order = world.order([one("DOOR-S-EU"), one("EYE-T-B")]);
    expect(world.orders.removeItem(order.id, order.items[0]?.id ?? 0).items.map(({ choices }) => choices[0]?.sku)).toEqual(["EYE-T-B"]);
  });
});

describe("pasted lines", () => {
  const read = (text: string) =>
    readPasted(world.catalog, "eu", text).map((line) => {
      if (line.kind === "found") return `${line.quantity} ${line.item.sku}`;
      if (line.kind === "choose") return `${line.quantity} of ${line.items.map(({ sku }) => sku).join("/")}`;
      return line.kind === "otherStore" ? `store ${line.store}` : "unknown";
    });

  it("reads SKUs with and without quantity", () => {
    expect(read("DOOR-S-EU\n\n 3 x eye-t-b \nEYE-T-B x2\nDOOR-S; 4\ngate-one 5\nPATCH-100%,7\n0 DOOR-S")).toEqual([
      "1 DOOR-S-EU",
      "3 EYE-T-B",
      "2 EYE-T-B",
      "4 DOOR-S-EU",
      "5 GATE-ONE-EU",
      "7 PATCH-100%",
      "unknown",
    ]);
  });

  it("reads links of the store, and asks which variant when the link does not say", () => {
    expect(
      read(
        [
          "https://eu.store.ui.com/eu/en/products/eye-turret?variant=eye-t-w",
          "https://store.ui.com/eu/en/category/all-physical-security/products/door-sensor 2",
          "https://eu.store.ui.com/eu/en/products/eye-turret",
          "https://uk.store.ui.com/uk/en/products/eye-turret?variant=eye-t-w",
          "https://eu.store.ui.com/eu/en/products/not-there",
          "https://eu.store.ui.com/eu/en",
          "https://example.test/eu/en/products/eye-turret",
        ].join("\n"),
      ),
    ).toEqual(["1 EYE-T-W", "2 DOOR-S-EU", "1 of EYE-T-B/EYE-T-W", "store uk", "unknown", "unknown", "unknown"]);
  });
});

describe("export and import", () => {
  it("brings orders back as they were, frozen prices included", () => {
    const open = world.order([{ quantity: 2, optional: true, choices: [{ sku: "EYE-T-W" }, { sku: "DOOR-S-EU", multiplier: 3 }] }], ITALY);
    world.orders.update(open.id, { name: "Shop", alerts: { price: false } });
    world.orders.purchase(world.order([one("DOOR-S-EU")]).id);
    const split = world.order([one("DOOR-S-EU"), one("EYE-T-B")]);
    world.orders.purchase(split.id, new Map([[split.items[0]?.id ?? 0, 1]]));
    const text = JSON.stringify(exportOrders(world.orders.list()));
    const other = createWorld();
    const report = importOrders(other.db, other.orders, other.catalog, text);
    expect(JSON.stringify(exportOrders(report.orders))).toBe(text);
    expect(report.unknownSkus).toEqual(["EYE-T-W", "DOOR-S-EU", "EYE-T-B"]);
    expect(report.orders.map(({ state }) => state)).toEqual(["open", "purchased", "open", "purchased"]);
    expect(report.orders.map(({ partOf }) => partOf)).toEqual([null, null, null, report.orders[2]?.id]);
  });

  it("imports everything or nothing, and says why", () => {
    const load = (body: unknown) => () => importOrders(world.db, world.orders, world.catalog, typeof body === "string" ? body : JSON.stringify(body));
    const good = { name: "A", store: "eu", vat: false, country: null, items: [one("DOOR-S-EU")] };
    const file = (...orders: unknown[]) => ({ format: "stocknock-orders", version: 1, orders });
    expect(load("{")).toThrow("not JSON");
    expect(load({ format: "other" })).toThrow("not a Stocknock export");
    expect(load(file(good, { ...good, name: "" }))).toThrow("orders.1.name");
    expect(load(file(good, { ...good, state: "purchased" }))).toThrow("frozen prices");
    const bought = { ...good, state: "purchased", purchase: { at: 0, taxRate: null, entries: [] } };
    for (const orders of [[good, { ...good, partOf: 0 }], [good, { ...bought, partOf: 1 }], [good, { ...bought, partOf: 5 }], [good, { ...bought, partOf: 0 }, { ...bought, partOf: 1 }]]) {
      expect(load(file(...orders)), JSON.stringify(orders)).toThrow("A part must be a bought order");
    }
    expect(world.orders.list()).toEqual([]);
    expect(load(file(good))().unknownSkus).toEqual([]);
  });

  it("never exports the address of a destination", async () => {
    await world.destinations.add({ name: "Phone", url: "json://very-secret-token/path" });
    world.order([one("DOOR-S-EU")]);
    expect(JSON.stringify(exportOrders(world.orders.list()))).not.toContain("secret");
  });
});

describe("message for the client", () => {
  const share = (order: Order, prices: SharedPrices, locale: "en" | "it" = "it") =>
    shareMessage(order, world.orders.summary(order), { prices, cart: null, locale, now: world.clock.now(), timeZone: "Europe/Rome" }).replaceAll("\u00a0", " ");

  it("lists items, links, state and total for every choice of prices", () => {
    const order = world.order([{ ...one("GATE-ONE-EU"), quantity: 3 }, { ...one("EYE-T-W"), optional: true }], ITALY);
    expect(share(order, "gross")).toBe(`Office, store UniFi Europa

3 × Gate One: 1.808,04 €
https://eu.store.ui.com/eu/en/products/gate-one?variant=gate-one-eu

1 × Eye Turret, White: 218,38 € (facoltativo, esaurito, rientro previsto 31 dic 2026)
https://eu.store.ui.com/eu/en/products/eye-turret?variant=eye-t-w

Totale: 2.026,42 €, IVA inclusa
Il totale comprende i facoltativi
Prezzi e disponibilità del 22 dic 2026, spedizione esclusa`);
    expect(share(order, "net", "en")).toContain("Total: €1,661.00, VAT excluded");
    const both = share(order, "both");
    expect(both).toContain("3 × Gate One: 1.482,00 € + IVA = 1.808,04 €\n");
    expect(both).toContain("\n\nTotale: 1.661,00 €, IVA esclusa\nTotale: 2.026,42 €, IVA inclusa\n");
    const none = share(order, "none");
    expect(none).not.toContain("€");
    expect(none).toContain("Disponibilità del 22 dic 2026");
  });

  it("starts from the choice of the order and never invents a rate", async () => {
    const italian = world.order([one("DOOR-S-EU")], ITALY);
    const plain = world.order([one("DOOR-S-EU")]);
    expect(defaultSharedPrices(italian, world.orders.summary(italian))).toBe("both");
    expect(defaultSharedPrices(plain, world.orders.summary(plain))).toBe("net");
    expect(sharedPricesFor(world.orders.summary(italian))).toEqual(["none", "net", "gross", "both"]);
    await world.sync.round("us", [], "timer");
    const american = world.order([one("DOOR-S-EU")], { store: "us" });
    expect(sharedPricesFor(world.orders.summary(american))).toEqual(["none", "net"]);
    for (const prices of ["gross", "both"] as const) expect(share(american, prices, "en")).toMatch(/Door Sensor: US\$35\.00\n[\s\S]*Total: US\$35\.00, taxes excluded\n(?!Total)/);
  });

  it("says when an item has no price or is not in the catalogue", () => {
    const text = share(world.order([one("NOT-THERE"), one("DOOR-S-EU")]), "net");
    expect(text).toContain("1 × NOT-THERE: senza prezzo (non trovato nel catalogo)");
    expect(text).toContain("Il totale non comprende gli articoli senza prezzo");
  });

  it("gives the preferred variant its own state and date", async () => {
    Object.assign(world.store.variant("EYE-T-B"), { status: "ComingSoon", restock: "2026-12-30" });
    world.order([one("EYE-T-B")]);
    await world.next();
    const text = share(world.order([{ choices: [{ sku: "EYE-T-W" }, { sku: "EYE-T-B" }] }]), "none");
    expect(text).toContain("1 × Eye Turret, White (esaurito, rientro previsto 31 dic 2026)");
  });

  it("keeps the date of the purchase", () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    world.orders.purchase(id);
    world.clock.advance(10 * 86_400_000);
    expect(share(world.orders.get(id), "net")).toContain("22 dic 2026");
  });
});
