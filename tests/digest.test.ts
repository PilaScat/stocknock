import { beforeEach, describe, expect, it } from "vitest";
import { HOUR, MINUTE } from "../src/clock.js";
import type { SettingsValues } from "../src/settings.js";
import { createWorld, type World } from "./support/world.js";

const one = (sku: string) => ({ choices: [{ sku }] });

let world: World;

const sent = () => world.notifier.sent.map(({ title, body }) => `${title}\n${body}`.replaceAll("\u00a0", " "));

async function tickAt(iso: string): Promise<number> {
  world.clock.time = Date.parse(iso);
  const before = world.notifier.sent.length;
  await world.watcher.tick();
  return world.notifier.sent.length - before;
}

async function liveUntil(iso: string): Promise<string[]> {
  const leftAt: string[] = [];
  while (world.clock.now() < Date.parse(iso)) {
    const before = world.notifier.sent.length;
    const at = new Date(world.clock.now()).toISOString().slice(5, 16);
    await world.watcher.tick();
    if (world.notifier.sent.length > before) leftAt.push(at);
    world.clock.advance(5 * MINUTE);
  }
  return leftAt;
}

async function worldAt(iso: string, settings: Partial<SettingsValues>): Promise<void> {
  world = createWorld();
  world.clock.time = Date.parse(iso) - 2 * HOUR;
  await world.sync.round("eu", [], "timer");
  await world.destinations.add({ name: "Phone", url: "json://phone.test" });
  world.settings.save({ dailySummary: true, ...settings });
  world.order([one("DOOR-S-EU")]);
  world.clock.time = Date.parse(iso);
  await world.watcher.tick();
}

beforeEach(() => worldAt("2026-12-22T10:00:00Z", {}));

describe("summary at set times", () => {
  it("is off until it is turned on, at nine and once a day", async () => {
    expect(createWorld().settings.values()).toMatchObject({ dailySummary: false, summaryAt: "09:00", summaryAlsoAt: "" });
    expect(await liveUntil("2026-12-24T12:00:00Z")).toEqual(["12-23T08:00", "12-24T08:00"]);
    world.settings.save({ dailySummary: false });
    expect(await liveUntil("2026-12-26T12:00:00Z")).toEqual([]);
  });

  it("leaves at both times, midnight included", async () => {
    world.settings.save({ summaryAt: "00:00", summaryAlsoAt: "18:30" });
    expect(await liveUntil("2026-12-24T00:00:00Z")).toEqual(["12-22T17:30", "12-22T23:00", "12-23T17:30", "12-23T23:00"]);
  });

  it("sends nothing at once when it is turned on, or its time moves back", async () => {
    world.settings.save({ dailySummary: false });
    expect(await tickAt("2026-12-23T09:00:00Z")).toBe(0);
    world.settings.save({ dailySummary: true });
    expect(await tickAt("2026-12-23T09:01:00Z")).toBe(0);
    world.settings.save({ summaryAt: "08:00" });
    expect(await tickAt("2026-12-23T09:02:00Z")).toBe(0);
    world.settings.save({ summaryAt: "10:05" });
    expect(await tickAt("2026-12-23T09:05:00Z")).toBe(1);
  });

  it("is not lost during a long round, nor over a night or more without ticks, and leaves once", async () => {
    await tickAt("2026-12-23T07:59:50Z");
    expect(await tickAt("2026-12-23T08:04:00Z")).toBe(1);
    expect(await tickAt("2026-12-23T08:04:20Z")).toBe(0);
    world.settings.save({ summaryAt: "23:50" });
    await tickAt("2026-12-23T22:40:00Z");
    expect(await tickAt("2026-12-23T23:10:00Z")).toBe(1);
    world.settings.save({ summaryAt: "12:00" });
    await tickAt("2026-12-24T12:00:00Z");
    expect(await tickAt("2026-12-26T06:00:00Z")).toBe(1);
  });

  it("skips a time that passed while the app was stopped", async () => {
    world.clock.time = Date.parse("2026-12-23T08:00:30Z");
    world = world.restart();
    await world.watcher.tick();
    expect(sent()).toEqual([]);
  });

  it("leaves once also when the clock changes, apart from the hour that comes twice", async () => {
    await worldAt("2027-03-27T12:00:00Z", { summaryAt: "02:30", summaryAlsoAt: "09:00" });
    expect(await liveUntil("2027-03-28T12:00:00Z")).toEqual(["03-28T01:00", "03-28T07:00"]);
    await worldAt("2026-10-24T12:00:00Z", { summaryAt: "09:00", summaryAlsoAt: "23:59" });
    expect(await liveUntil("2026-10-26T12:00:00Z")).toEqual(["10-24T22:00", "10-25T08:00", "10-25T23:00", "10-26T08:00"]);
    await worldAt("2026-10-24T12:00:00Z", { summaryAt: "02:30" });
    expect(await liveUntil("2026-10-25T12:00:00Z")).toEqual(["10-25T00:30", "10-25T01:30"]);
  });

  it("writes one message for each open order, to its destinations, with what is missing and the total", async () => {
    world.settings.save({ language: "it", summaryAt: "12:00" });
    world.orders.remove(1);
    const mail = await world.destinations.add({ name: "Mail", url: "json://mail.test" });
    await world.tax.refresh("eu", "IT");
    world.order([one("DOOR-S-EU"), one("EYE-T-W")], { name: "Office", vat: true, country: "IT" });
    world.order([one("DOOR-S-EU")], { name: "Home" });
    world.order([one("DOOR-S-EU"), { ...one("EYE-T-W"), optional: true }], { name: "Garage" });
    world.order([{ ...one("DOOR-S-EU"), optional: true }], { name: "Spares" });
    world.order([one("NOT-READ")], { name: "Unknown" });
    world.order([], { name: "Empty" });
    world.orders.purchase(world.order([one("DOOR-S-EU")], { name: "Bought" }).id);
    for (const { id, name } of world.orders.list()) world.orders.setDestinations(id, name === "Home" ? [mail] : [1]);
    world.clock.time = Date.parse("2026-12-22T11:00:00Z");
    await world.watcher.tick();
    expect(sent().sort()).toEqual([
      "Garage: pronto, disponibili 1 di 2\nTotale 214,00 €, IVA esclusa",
      "Home: tutto disponibile\nTotale 35,00 €, IVA esclusa",
      "Office: disponibili 1 di 2\nEye Turret, White: esaurito, rientro previsto 31 dic 2026\nTotale 261,08 €, IVA inclusa",
      "Spares: disponibili 1 di 1\nTotale 35,00 €, IVA esclusa",
    ]);
    expect(world.notifier.sent.filter(({ url }) => url === "json://mail.test").map(({ title }) => title)).toEqual(["Home: tutto disponibile"]);
  });

  it("waits for the end of the quiet hours", async () => {
    world.settings.save({ quietHours: true, quietFrom: "22:00", quietTo: "10:00" });
    expect(await liveUntil("2026-12-23T12:00:00Z")).toEqual(["12-23T09:00"]);
  });
});
