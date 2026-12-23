import { beforeEach, describe, expect, it } from "vitest";
import { DAY, HOUR, MINUTE } from "../src/clock.js";
import { createWorld, type World } from "./support/world.js";

const DOOR = { choices: [{ sku: "DOOR-S-EU" }] };
const DOOR_PAGE = "category/all-physical-security";

let world: World;

async function live(ms: number): Promise<void> {
  const end = world.clock.now() + ms;
  while (world.clock.now() < end) {
    await world.watcher.tick();
    world.clock.advance(MINUTE);
  }
}

const sent = () => world.notifier.sent.map(({ title }) => title);
const NOT_READABLE = "UniFi store Europe: not readable";
const READABLE = "UniFi store Europe: readable again";

beforeEach(async () => {
  world = createWorld();
  await world.sync.round("eu", [], "timer");
  await world.destinations.add({ name: "Phone", url: "json://phone.test" });
  world.settings.save({ storeAlert: true });
  world.order([DOOR]);
  await live(HOUR);
});

describe("store that cannot be read", () => {
  it("is told once after three hours of refusals, and once more when it can be read again", async () => {
    world.store.requests.length = 0;
    world.store.refuse = { status: 429 };
    const start = world.schedule.nextAt("eu", "timer");
    await live(start - world.clock.now() + 3 * HOUR - 5 * MINUTE);
    expect(world.store.requests.map(({ at }) => Math.round((at - start) / MINUTE))).toEqual([0, 30, 90]);
    expect(sent()).toEqual([]);
    await live(20 * MINUTE);
    expect(world.notifier.sent).toEqual([
      { url: "json://phone.test", title: NOT_READABLE, body: expect.stringMatching(/^Checks failing since 1\d:\d\d, order alerts may be missing\nThe store refused the last check, the next one waits longer$/) as string },
    ]);
    await live(6 * HOUR);
    expect(sent()).toEqual([NOT_READABLE]);
    expect(world.store.requests.slice(0, 4).map(({ at }) => Math.round((at - start) / MINUTE))).toEqual([0, 30, 90, 210]);
    world.store.refuse = null;
    await live(7 * HOUR);
    expect(sent()).toEqual([NOT_READABLE, READABLE]);
    expect(world.notifier.sent[1]?.body).toMatch(/^Checks working since \d\d:\d\d$/);
    await live(DAY);
    expect(sent()).toHaveLength(2);
  });

  it("is told in the language of the alerts, after the hours chosen", async () => {
    world.settings.save({ language: "it", storeAlertHours: 1 });
    world.store.offline = true;
    await live(80 * MINUTE);
    expect(world.notifier.sent.map(({ title, body }) => `${title}\n${body}`)).toEqual([
      expect.stringMatching(/^Store UniFi Europa: non si legge\nControlli falliti dalle 12:\d\d, possono mancare avvisi sugli ordini\nStore non raggiungibile all'ultimo controllo$/),
    ]);
  });

  it("is told when the page of an item cannot be read, not when an unrelated one cannot", async () => {
    world.store.broken.add("category/all-wifi");
    await live(30 * HOUR);
    expect(world.schedule.state("eu").problem).toBe("unread");
    expect(sent()).toEqual([]);
    world.store.broken.add(DOOR_PAGE);
    await live(4 * HOUR);
    expect(sent()).toEqual([NOT_READABLE]);
    expect(world.notifier.sent[0]?.body).toContain("The last check could not read every page");
    world.store.broken.delete(DOOR_PAGE);
    await live(HOUR);
    expect(sent()).toEqual([NOT_READABLE, READABLE]);
  });

  it("is told also when the failure is not the fault of the store", async () => {
    const { savePage } = Object.getPrototypeOf(world.catalog) as { savePage: () => void };
    world.catalog.savePage = () => {
      throw new Error("disk full");
    };
    world.store.variant("DOOR-S-EU").price = 4_000;
    await live(4 * HOUR);
    expect(sent()).toEqual([NOT_READABLE]);
    world.catalog.savePage = savePage;
    await live(HOUR);
    expect(sent()).toContain(READABLE);
  });

  it("is not told for a single failure, however long the interval", async () => {
    world.settings.save({ intervalMinutes: 6 * 60 });
    world.store.offline = true;
    await live(5 * HOUR);
    expect(world.schedule.state("eu").failedRounds).toBe(1);
    world.store.offline = false;
    await live(DAY);
    expect(sent()).toEqual([]);
    expect(world.schedule.state("eu")).toMatchObject({ failingSince: null, failedRounds: 0, toldAt: null });
  });

  it("does not count a refused VAT page, nor a product that is gone", async () => {
    world.orders.update(1, { vat: true, country: "FR" });
    const answer = world.store.fetch;
    let refused = 0;
    const withoutRates: typeof fetch = (input, init) => {
      if (!new Headers(init?.headers).has("cookie")) return answer(input, init);
      refused += 1;
      return Promise.resolve(new Response("", { status: 429 }));
    };
    Object.assign(world.store, { fetch: withoutRates });
    await live(4 * HOUR);
    expect(refused).toBeGreaterThan(1);
    expect(world.schedule.state("eu").failingSince).toBeNull();
    Object.assign(world.store, { fetch: answer });
    world.store.products = world.store.products.filter(({ slug }) => slug !== "door-sensor");
    await live(2 * DAY);
    expect(sent()).toEqual(["Office: no longer complete"]);
    expect(world.schedule.state("eu").failingSince).toBeNull();
  });

  it("waits for an order with a destination, and says that it is back only after saying that it was lost", async () => {
    world.orders.setDestinations(1, []);
    world.store.offline = true;
    await live(4 * HOUR);
    expect(world.schedule.state("eu").toldAt).toBeNull();
    world.store.offline = false;
    await live(HOUR);
    world.store.offline = true;
    await live(4 * HOUR);
    expect(sent()).toEqual([]);
    world.orders.setDestinations(1, world.destinations.list().map(({ id }) => id));
    await live(5 * MINUTE);
    expect(sent()).toEqual([NOT_READABLE]);
    world.store.offline = false;
    await live(HOUR);
    expect(sent()).toEqual([NOT_READABLE, READABLE]);
  });

  it("starts from zero for an order closed and opened again days later", async () => {
    world.store.offline = true;
    await live(2 * HOUR);
    world.orders.purchase(1);
    await live(2 * DAY);
    world.orders.reopen(1);
    await live(2 * HOUR);
    expect(sent()).toEqual([]);
    await live(2 * HOUR);
    expect(sent()).toEqual([NOT_READABLE]);
    world.orders.removeItem(1, world.orders.get(1).items[0]?.id ?? 0);
    world.store.offline = false;
    await live(HOUR);
    expect(sent()).toEqual([NOT_READABLE]);
  });

  it("counts only the hours in which the app was running", async () => {
    world.store.offline = true;
    await live(2 * HOUR);
    world.clock.advance(10 * HOUR);
    world = world.restart();
    await live(2 * HOUR);
    expect(sent()).toEqual([]);
    await live(90 * MINUTE);
    expect(sent()).toEqual([NOT_READABLE]);
    world = world.restart();
    await live(4 * HOUR);
    expect(sent()).toEqual([NOT_READABLE]);
  });

  it("says nothing with the alert off, as it is at the start, nor right after it is turned on", async () => {
    expect(createWorld().settings.values()).toMatchObject({ storeAlert: false, storeAlertHours: 3 });
    world.settings.save({ storeAlert: false });
    world.store.offline = true;
    await live(DAY);
    world.settings.save({ storeAlert: true });
    await live(HOUR);
    expect(sent()).toEqual([]);
  });

  it("writes once to each destination of the open orders of that store", async () => {
    const mail = await world.destinations.add({ name: "Mail", url: "json://mail.test" });
    world.orders.setDestinations(world.order([DOOR], { name: "Home" }).id, [mail]);
    world.orders.setDestinations(world.order([DOOR], { name: "Garage" }).id, [mail]);
    const other = await world.destinations.add({ name: "Chat", url: "json://chat.test" });
    world.orders.setDestinations(world.order([], { name: "London", store: "uk" }).id, [other]);
    world.store.offline = true;
    await live(4 * HOUR);
    expect(world.notifier.sent.map(({ url }) => url).sort()).toEqual(["json://mail.test", "json://phone.test"]);
  });
});
