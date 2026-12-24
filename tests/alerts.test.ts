import { beforeEach, describe, expect, it } from "vitest";
import { DAY, HOUR } from "../src/clock.js";
import { createWorld, type World } from "./support/world.js";

const one = (sku: string) => ({ choices: [{ sku }] });

let world: World;

const set = (sku: string, changes: Record<string, unknown>) => Object.assign(world.store.variant(sku), changes);
const inStock = { status: "Available", restock: undefined, soldOutAt: undefined };

async function messages(): Promise<string[]> {
  world.notifier.sent.length = 0;
  await world.next();
  return world.notifier.sent.map(({ title, body }) => `${title}\n${body}`.replaceAll("\u00a0", " "));
}

beforeEach(async () => {
  world = createWorld();
  await world.sync.round("eu", [], "timer");
  await world.destinations.add({ name: "Phone", url: "json://phone.test" });
  world.settings.save({ language: "it" });
});

describe("alerts", () => {
  it("says once that an order is ready, with what came back and the total", async () => {
    world.order([one("DOOR-S-EU"), one("EYE-T-W")]);
    expect(await messages()).toEqual([]);
    set("EYE-T-W", inStock);
    expect(await messages()).toEqual([
      "Office: tutto disponibile\nDisponibile: Eye Turret, White\nhttps://eu.store.ui.com/eu/en/products/eye-turret?variant=eye-t-w\nTotale 214,00 €, IVA esclusa",
    ]);
    expect(await messages()).toEqual([]);
  });

  it("says when a ready order is not complete any more", async () => {
    world.order([one("DOOR-S-EU")]);
    set("DOOR-S-EU", { status: "SoldOut", restock: "2027-01-05" });
    expect(await messages()).toEqual(["Office: non più completo\nNon più disponibile: Door Sensor, esaurito, rientro previsto 5 gen 2027"]);
  });

  it("says nothing about an order that is ready when it is created or edited", async () => {
    const { id, items } = world.order([one("DOOR-S-EU"), one("EYE-T-W")]);
    world.orders.removeItem(id, items[1]?.id ?? 0);
    expect(world.orders.summary(world.orders.get(id)).ready).toBe(true);
    expect(await messages()).toEqual([]);
  });

  it("takes the first read of a store as the starting point", async () => {
    world.order([one("DOOR-S-EU")], { store: "uk" });
    await world.next("uk");
    expect(world.notifier.sent).toEqual([]);
  });

  it("sends one message per order and per round, whatever changed", async () => {
    world.order([one("DOOR-S-EU"), one("EYE-T-W"), one("GATE-ONE-EU")]);
    world.order([one("GATE-ONE-EU"), one("EYE-T-W")], { name: "Home" });
    set("DOOR-S-EU", { status: "SoldOut" });
    set("EYE-T-W", { restock: "2027-01-10" });
    set("GATE-ONE-EU", { price: 40_000, withSurcharges: 44_500 });
    const sent = await messages();
    expect(sent).toEqual([
      "Office: disponibili 1 di 3\nNon più disponibile: Door Sensor, esaurito\nRientro spostato dal 31 dic 2026 al 10 gen 2027: Eye Turret, White\nDa 494,00 € a 445,00 €: Gate One\nTotale da 708,00 € a 659,00 €, IVA esclusa",
      "Home: disponibili 1 di 2\nDa 494,00 € a 445,00 €: Gate One\nRientro spostato dal 31 dic 2026 al 10 gen 2027: Eye Turret, White\nTotale da 673,00 € a 624,00 €, IVA esclusa",
    ]);
  });

  it("does not warn when one accepted variant replaces another", async () => {
    world.order([{ choices: [{ sku: "EYE-T-B" }, { sku: "EYE-T-W" }] }]);
    set("EYE-T-B", { status: "SoldOut" });
    set("EYE-T-W", inStock);
    expect(await messages()).toEqual([]);
  });

  it("tells the old and the new total when another accepted variant counts", async () => {
    world.order([{ choices: [{ sku: "DOOR-S-EU" }, { sku: "GATE-ONE-EU" }] }], { vat: true, country: "IT" });
    await world.next();
    set("DOOR-S-EU", { status: "SoldOut" });
    expect(await messages()).toEqual(["Office: prezzo cambiato\nDa 42,70 € a 602,68 €: 1 × Gate One al posto di 1 × Door Sensor\nTotale da 42,70 € a 602,68 €, IVA inclusa"]);
    expect(await messages()).toEqual([]);
    set("DOOR-S-EU", inStock);
    expect(await messages()).toEqual(["Office: prezzo cambiato\nDa 602,68 € a 42,70 €: 1 × Door Sensor al posto di 1 × Gate One\nTotale da 602,68 € a 42,70 €, IVA inclusa"]);
  });

  it("counts the pieces of each variant, and a price that moves in the same round", async () => {
    world.order([{ quantity: 2, choices: [{ sku: "GATE-ONE-EU" }, { sku: "DOOR-S-EU", multiplier: 3 }] }]);
    set("GATE-ONE-EU", { status: "SoldOut" });
    set("DOOR-S-EU", { price: 4_000, withSurcharges: 4_000 });
    expect((await messages())[0]).toBe("Office: prezzo cambiato\nDa 988,00 € a 240,00 €: 6 × Door Sensor al posto di 2 × Gate One\nTotale da 988,00 € a 240,00 €, IVA esclusa");
  });

  it("keeps quiet about the variant that counts when the prices are off", async () => {
    const { id } = world.order([{ choices: [{ sku: "DOOR-S-EU" }, { sku: "GATE-ONE-EU" }] }]);
    world.orders.update(id, { alerts: { ready: true, items: true, restock: true, price: false } });
    await world.next();
    set("DOOR-S-EU", { status: "SoldOut" });
    expect(await messages()).toEqual([]);
  });

  it("warns for every price change, up and down, with VAT when the order has it", async () => {
    world.order([{ ...one("DOOR-S-EU"), quantity: 2 }], { vat: true, country: "IT" });
    await world.next();
    set("DOOR-S-EU", { price: 4_000 });
    expect(await messages()).toEqual(["Office: prezzo cambiato\nDa 42,70 € a 48,80 €: Door Sensor\nTotale da 85,40 € a 97,60 €, IVA inclusa"]);
    set("DOOR-S-EU", { price: 3_000 });
    expect((await messages())[0]).toContain("Da 48,80 € a 36,60 €");
  });

  it("does not take a missing price for a change", async () => {
    world.order([one("DOOR-S-EU")]);
    set("DOOR-S-EU", { price: 0, withSurcharges: 0 });
    expect(await messages()).toEqual([]);
    set("DOOR-S-EU", { price: 3_500, withSurcharges: 3_500 });
    expect(await messages()).toEqual([]);
  });

  it("follows the return date: set, removed and passed, the last one once and the day after", async () => {
    world.order([one("EYE-T-W")]);
    set("EYE-T-W", { restock: undefined });
    expect(await messages()).toEqual(["Office: disponibili 0 di 1\nData di rientro tolta, era 31 dic 2026: Eye Turret, White"]);
    set("EYE-T-W", { restock: "2026-12-24" });
    expect((await messages())[0]).toContain("Rientro previsto 24 dic 2026: Eye Turret, White");
    world.clock.time = Date.parse("2026-12-24T22:30:00Z");
    expect(await messages()).toEqual([]);
    world.clock.time = Date.parse("2026-12-24T23:30:00Z");
    expect(await messages()).toEqual(["Office: disponibili 0 di 1\nAtteso per il 24 dic 2026, ancora non disponibile: Eye Turret, White"]);
    world.clock.advance(DAY);
    expect(await messages()).toEqual([]);
  });

  it("does not repeat a date already passed when the item is added", async () => {
    set("EYE-T-W", { restock: "2026-12-01" });
    world.order([one("DOOR-S-EU")]);
    world.clock.advance(DAY);
    await world.next();
    world.order([one("EYE-T-W")], { name: "Late" });
    expect(await messages()).toEqual([]);
  });

  it("tells a preorder and a product removed from the catalogue", async () => {
    world.order([one("EYE-T-W"), one("DOOR-S-EU")]);
    set("EYE-T-W", { status: "PreOrderUnlock", restock: undefined });
    expect((await messages())[0]).toContain("Preordine aperto: Eye Turret, White\nhttps://");
    world.store.products = world.store.products.filter(({ slug }) => slug !== "door-sensor");
    expect(await messages()).toEqual(["Office: disponibili 0 di 2\nTolto dal catalogo: Door Sensor"]);
  });

  it("respects the switches of the order", async () => {
    const { id } = world.order([one("DOOR-S-EU"), one("GATE-ONE-EU")]);
    world.orders.update(id, { alerts: { items: false, restock: false, price: false } });
    set("GATE-ONE-EU", { price: 1_000, withSurcharges: 1_000 });
    expect(await messages()).toEqual([]);
    set("DOOR-S-EU", { status: "ComingSoon", restock: "2027-01-05" });
    expect(await messages()).toEqual(["Office: non più completo\nDoor Sensor: in arrivo, rientro previsto 5 gen 2027"]);
    world.orders.update(id, { alerts: { ready: false } });
    set("DOOR-S-EU", inStock);
    expect(await messages()).toEqual([]);
  });

  it("keeps what an unreadable page hides for the next round", async () => {
    world.order([one("EYE-T-W")]);
    world.store.broken.add("category/all-physical-security");
    set("EYE-T-W", inStock);
    expect(await messages()).toEqual([]);
    world.store.broken.clear();
    expect((await messages())[0]).toContain("tutto disponibile");
  });

  it("does not lose a change read just before an edit", async () => {
    const { id } = world.order([one("EYE-T-W")]);
    set("EYE-T-W", inStock);
    world.clock.advance(DAY);
    await world.sync.round("eu", ["EYE-T-W"], "timer");
    world.orders.addItems(id, [one("DOOR-S-EU")]);
    await world.outbox.deliver();
    expect(world.notifier.sent.map(({ title }) => title)).toEqual(["Office: tutto disponibile"]);
  });

  it("stops for a bought order and starts afresh when it is reopened", async () => {
    const { id } = world.order([one("EYE-T-W")]);
    world.orders.purchase(id);
    set("EYE-T-W", inStock);
    world.order([one("EYE-T-B")], { name: "Other" });
    expect(await messages()).toEqual([]);
    world.orders.reopen(id);
    expect(await messages()).toEqual([]);
  });

  it("takes an old catalogue as no starting point, for a new order and for a reopened one", async () => {
    const { id } = world.order([one("EYE-T-W")]);
    world.orders.purchase(id);
    set("EYE-T-W", { ...inStock, price: 20_000 });
    world.clock.advance(20 * DAY);
    world.orders.reopen(id);
    world.order([one("EYE-T-W")], { name: "New" });
    expect(await messages()).toEqual([]);
    set("EYE-T-W", { price: 21_000 });
    expect((await messages()).map((text) => text.split("\n")[0])).toEqual(["Office: prezzo cambiato", "New: prezzo cambiato"]);
  });

  it("still tells that an order is ready when an item is added from a category not read lately", async () => {
    const { id } = world.order([one("EYE-T-W")]);
    await world.next();
    world.orders.addItems(id, [one("GATE-ONE-EU")]);
    set("EYE-T-W", inStock);
    expect((await messages())[0]).toContain("Office: tutto disponibile\nDisponibile: Eye Turret, White");
  });

  it("gives a date and a preorder to the variant they belong to", async () => {
    set("EYE-T-B", { status: "SoldOut" });
    world.order([{ choices: [{ sku: "EYE-T-W" }, { sku: "EYE-T-B" }] }]);
    await world.next();
    set("EYE-T-B", { status: "ComingSoon", restock: "2026-12-30" });
    expect(await messages()).toEqual(["Office: disponibili 0 di 1\nRientro spostato dal 31 dic 2026 al 30 dic 2026: Eye Turret, Black"]);
    set("EYE-T-B", { status: "PreOrderUnlock", restock: undefined });
    expect((await messages())[0]).toContain("Preordine aperto: Eye Turret, Black\nhttps://eu.store.ui.com/eu/en/products/eye-turret?variant=eye-t-b");
  });

  it("does not say everything when an optional item is missing", async () => {
    set("DOOR-S-EU", { status: "SoldOut" });
    world.clock.advance(DAY);
    await world.sync.round("eu", [], "timer");
    world.order([one("DOOR-S-EU"), { ...one("EYE-T-W"), optional: true }]);
    set("DOOR-S-EU", inStock);
    expect((await messages())[0]).toContain("Office: pronto, disponibili 1 di 2\n");
  });

  it("goes on with the round when an order is deleted halfway", async () => {
    const { id } = world.order([one("EYE-T-W")]);
    world.order([one("EYE-T-W")], { name: "Home" });
    set("EYE-T-W", inStock);
    const round = messages();
    world.orders.remove(id);
    expect((await round).map((text) => text.split("\n")[0])).toEqual(["Home: tutto disponibile"]);
  });

  it("writes only to the destinations of the order", async () => {
    const second = await world.destinations.add({ name: "Mail", url: "json://mail.test" });
    const { id } = world.order([one("EYE-T-W")]);
    expect(world.orders.destinationIds(id)).toHaveLength(2);
    world.orders.setDestinations(id, [second, second]);
    set("EYE-T-W", { ...inStock, status: "Backorder" });
    const sent = await messages();
    expect(world.notifier.sent.map(({ url }) => url)).toEqual(["json://mail.test"]);
    expect(sent[0]).toContain("Disponibile: Eye Turret, White, su ordinazione");
  });
});

describe("watcher", () => {
  it("checks only the stores with open orders, all in the same tick", async () => {
    await world.watcher.tick();
    expect(world.store.requests).toHaveLength(8);
    world.order([one("DOOR-S-EU")]);
    world.order([one("DOOR-S-EU")], { store: "ca" });
    world.clock.advance(DAY);
    world.store.requests.length = 0;
    await world.watcher.tick();
    expect(new Set(world.store.requests.map(({ url }) => url.hostname))).toEqual(new Set(["eu.store.ui.com", "ca.store.ui.com"]));
    world.store.requests.length = 0;
    await world.watcher.tick();
    expect(world.store.requests).toEqual([]);
  });

  it("joins a check already running instead of starting another", async () => {
    world.order([one("DOOR-S-EU")]);
    world.clock.advance(DAY);
    const [first, second] = await Promise.all([world.watcher.check("eu", "manual"), world.watcher.check("eu", "manual")]);
    expect(first).toBe(second);
    expect((await world.watcher.check("eu", "manual")).outcome).toBe("waiting");
  });

  it("asks the VAT rate once a day, and once an hour while it cannot have it", async () => {
    world.order([one("DOOR-S-EU")], { vat: true, country: "FR" });
    const asked = () => world.store.requests.filter(({ headers }) => headers.has("cookie")).length;
    await world.next();
    await world.next();
    expect(asked()).toBe(1);
    for (let round = 0; round < 4; round += 1) await world.next();
    expect(asked()).toBe(2);
  });

  it("leaves the first check to the first item of a new order", async () => {
    world.clock.advance(HOUR);
    const { id } = world.order([]);
    world.store.requests.length = 0;
    await world.watcher.tick();
    expect(world.store.requests).toHaveLength(0);
    world.orders.addItems(id, [one("DOOR-S-EU")]);
    await world.watcher.tick();
    expect(world.store.requests).toHaveLength(1);
  });

  it("logs a failure and goes on with the other stores", async () => {
    world.order([one("DOOR-S-EU")]);
    world.db.exec("DROP TABLE listings");
    world.clock.advance(DAY);
    await world.watcher.tick();
    expect(world.lines.some((line) => line.includes("tick failed") && line.includes("no such table"))).toBe(true);
  });
});
