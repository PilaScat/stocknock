import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { HOUR, MINUTE } from "../src/clock.js";
import { Apprise, secretsIn } from "../src/notify/apprise.js";
import { createApp } from "../src/web/app.js";
import { createWorld, type World } from "./support/world.js";

const dir = mkdtempSync(join(tmpdir(), "stocknock-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function standIn(name: string, code: string, timeoutMs?: number): Apprise {
  const script = join(dir, `${name}.mjs`);
  writeFileSync(script, `let input = "";\nfor await (const chunk of process.stdin) input += chunk;\nconst request = JSON.parse(input);\n${code}`);
  return new Apprise({ python: process.execPath, script, timeoutMs });
}

describe("Apprise process", () => {
  const url = "tgram://123456789:AbCdEfGhIjKl/%40channel";

  it("gives the address only through stdin", async () => {
    const echo = standIn("echo", `console.log(JSON.stringify({ ok: process.argv.length === 2 && request.body === "è", error: null }));`);
    expect(await echo.send(url, { title: "t", body: "è" })).toEqual({ ok: true });
    expect(await echo.check(url)).toMatchObject({ ok: false, kind: "silent", error: "Apprise did not say why" });
  });

  it("hides the token in what Apprise answers", async () => {
    const leaky = standIn("leaky", `console.log(JSON.stringify({ ok: false, error: "no route to AbCdEfGhIjKl for @channel at " + request.url }));`);
    expect(await leaky.check(url)).toEqual({ ok: false, kind: "refused", error: "no route to *** for *** at ***" });
  });

  it("reports a process that dies, talks nonsense, hangs or does not exist", async () => {
    const broken = [
      standIn("dies", "process.exit(3);"),
      standIn("nonsense", `console.log("hello");`),
      standIn("hangs", "setInterval(() => undefined, 1000); await new Promise(() => undefined);", 1_500),
      new Apprise({ python: join(dir, "missing"), script: "x" }),
    ];
    const results = await Promise.all(broken.map((apprise) => apprise.check(url)));
    expect(results.map((result) => (result.ok ? "" : result.error))).toEqual([
      "Apprise did not answer: exit code 3",
      expect.stringContaining("Apprise did not answer: Unexpected token"),
      "Apprise did not answer: it took too long",
      expect.stringContaining("ENOENT"),
    ]);
  });

  it("finds the secrets of an address even when they are encoded or malformed", () => {
    expect(secretsIn("x://us%65rname:pass%zzword@host-name")).toEqual(["x://us%65rname:pass%zzword@host-name", "us%65rname", "pass%zzword", "host-name", "username"]);
  });
});

describe("destinations and outbox", () => {
  let world: World;
  let phone: number;

  beforeEach(async () => {
    world = createWorld();
    phone = await world.destinations.add({ name: "Phone", url: "json://phone-token.test/abcdef" });
  });

  it("shows only the kind of address", () => {
    expect(world.destinations.list()).toEqual([{ id: phone, name: "Phone", kind: "apprise", address: "json://***" }]);
  });

  it("refuses an address Apprise cannot use and a name already taken", async () => {
    await expect(world.destinations.add({ name: "A", url: "not an address" })).rejects.toThrow("Not an Apprise address");
    await expect(world.destinations.add({ name: "A", url: "nonsense://x" })).rejects.toThrow("does not recognise");
    await expect(world.destinations.add({ name: "Phone", url: "json://other" })).rejects.toThrow("already a destination");
  });

  it("keeps a message until it goes, in order, and sends it once", async () => {
    world.notifier.failing = true;
    world.outbox.add([phone], { title: "first", body: "1" });
    world.outbox.add([phone], { title: "second", body: "2" });
    await world.outbox.deliver();
    expect(world.outbox.waiting()).toEqual([{ destinationId: phone, messages: 2, attempts: 1, failure: { kind: "refused", error: "connection refused" } }]);
    world.notifier.failing = false;
    await world.restart().outbox.deliver();
    expect(world.notifier.sent).toEqual([]);
    world.clock.advance(MINUTE);
    const restarted = world.restart();
    await Promise.all([restarted.outbox.deliver(), restarted.outbox.deliver()]);
    expect(world.notifier.sent.map(({ title }) => title)).toEqual(["first", "second"]);
    expect(world.outbox.waiting()).toEqual([]);
  });

  it("tries again at most every hour, for as long as it takes", async () => {
    world.notifier.failing = true;
    world.outbox.add([phone], { title: "t", body: "b" });
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await world.outbox.deliver();
      world.clock.advance(HOUR);
    }
    expect(world.outbox.waiting()[0]?.attempts).toBe(10);
  });

  it("sends a test message at once, or says why it did not go", async () => {
    expect(await world.destinations.sendTest(phone, "it")).toEqual({ ok: true });
    expect(world.notifier.sent).toEqual([
      { url: "json://phone-token.test/abcdef", title: "Stocknock: messaggio di prova", body: "Gli avvisi degli ordini arrivano qui" },
    ]);
    world.notifier.failing = true;
    expect(await world.destinations.sendTest(phone, "en")).toEqual({ ok: false, kind: "refused", error: "connection refused" });
    expect(world.outbox.waiting()).toEqual([]);
    expect(() => world.destinations.sendTest(99, "en")).toThrow("No destination 99");
  });

  it("does not hold the other destinations, and forgets a removed one", async () => {
    const mail = await world.destinations.add({ name: "Mail", url: "json://mail.test" });
    world.notifier.failing = true;
    world.outbox.add([phone], { title: "t", body: "b" });
    await world.outbox.deliver();
    world.notifier.failing = false;
    world.outbox.add([phone, mail], { title: "u", body: "b" });
    await world.outbox.deliver();
    expect(world.notifier.sent.map(({ url }) => url)).toEqual(["json://mail.test"]);
    world.destinations.remove(phone);
    expect(world.outbox.waiting()).toEqual([]);
  });

  it("keeps tokens and key out of the log", () => {
    world.log.warn(`failed json://phone-token.test/abcdef ${world.settings.statusKey()}`);
    expect(world.lines.join("")).toContain("failed *** ***");
  });
});

describe("settings", () => {
  it("keeps the interval at five minutes or more, even if the database says otherwise", () => {
    const world = createWorld();
    expect(world.settings.values()).toMatchObject({ language: "automatic", intervalMinutes: 15 });
    expect(() => world.settings.save({ intervalMinutes: 4 })).toThrow();
    world.settings.save({ intervalMinutes: 5, language: "it" });
    expect(world.restart().settings.values()).toMatchObject({ language: "it", intervalMinutes: 5 });
    world.db.exec("UPDATE settings SET value = '1' WHERE key = 'intervalMinutes'");
    expect(world.settings.values().intervalMinutes).toBe(15);
  });
});

describe("quiet hours", () => {
  let world: World;
  let phone: number;

  const at = (iso: string) => (world.clock.time = Date.parse(iso));
  const titles = () => world.notifier.sent.map(({ title }) => title);

  beforeEach(async () => {
    world = createWorld();
    phone = await world.destinations.add({ name: "Phone", url: "json://phone.test" });
    world.settings.save({ quietHours: true });
  });

  it("are off until they are turned on", async () => {
    world.settings.save({ quietHours: false });
    expect(createWorld().settings.values()).toMatchObject({ quietHours: false, quietFrom: "22:00", quietTo: "08:00" });
    at("2026-12-22T23:00:00Z");
    expect(world.quiet.end()).toBeNull();
    world.outbox.add([phone], { title: "night", body: "" });
    await world.outbox.deliver();
    expect(titles()).toEqual(["night"]);
  });

  it("go past midnight in local time, also when the clock changes", () => {
    for (const [iso, isQuiet] of [
      ["2026-12-22T20:59:00Z", false],
      ["2026-12-22T21:00:00Z", true],
      ["2026-12-22T23:00:00Z", true],
      ["2026-12-23T06:59:00Z", true],
      ["2026-12-23T07:00:00Z", false],
      ["2027-03-28T05:59:00Z", true],
      ["2027-03-28T06:00:00Z", false],
      ["2026-10-25T06:59:00Z", true],
      ["2026-10-25T07:00:00Z", false],
    ] as const) {
      at(iso);
      expect(world.quiet.end(), iso).toBe(isQuiet ? "08:00" : null);
    }
    world.settings.save({ quietFrom: "13:00", quietTo: "15:30" });
    at("2026-12-23T12:00:00Z");
    expect(world.quiet.end()).toBe("15:30");
    at("2026-12-23T23:30:00Z");
    expect(world.quiet.end()).toBeNull();
  });

  it("keep every message, then send them in order without counting an attempt", async () => {
    at("2026-12-22T21:30:00Z");
    for (const title of ["first", "second"]) world.outbox.add([phone], { title, body: "" });
    await world.outbox.deliver();
    expect(world.outbox.waiting()).toEqual([{ destinationId: phone, messages: 2, attempts: 0, failure: null }]);
    expect(await world.destinations.sendTest(phone, "en")).toEqual({ ok: true });
    expect(titles()).toEqual(["Stocknock: test message"]);
    at("2026-12-23T07:00:00Z");
    await world.watcher.tick();
    expect(titles().slice(1)).toEqual(["first", "second"]);
  });

  it("stop the messages also halfway through", async () => {
    at("2026-12-22T20:59:50Z");
    for (const title of ["first", "second"]) world.outbox.add([phone], { title, body: "" });
    const send = world.notifier.send.bind(world.notifier);
    world.notifier.send = (url, message) => {
      world.clock.advance(MINUTE);
      return send(url, message);
    };
    await world.outbox.deliver();
    expect(titles()).toEqual(["first"]);
    expect(world.outbox.waiting()).toMatchObject([{ messages: 1 }]);
  });
});

describe("status API", () => {
  it("answers only with the key, in either header", async () => {
    const world = createWorld();
    const app = createApp(world);
    const ask = async (headers: Record<string, string>) => (await app.request("/api/status", { headers })).status;
    const key = world.settings.statusKey();
    expect(await ask({})).toBe(401);
    expect(await ask({ authorization: "Bearer wrong" })).toBe(401);
    expect(await ask({ authorization: `Bearer ${key}` })).toBe(200);
    expect(await ask({ "x-api-key": key })).toBe(200);
    expect(world.settings.renewStatusKey()).not.toBe(key);
    expect(await ask({ "x-api-key": key })).toBe(401);
    expect(await (await app.request("/healthz")).json()).toEqual({ ok: true });
  });

  it("sums up orders, stores and unsent messages", async () => {
    const world = createWorld();
    await world.sync.round("eu", [], "timer");
    await world.tax.refresh("eu", "IT");
    const phone = await world.destinations.add({ name: "Phone", url: "json://phone.test" });
    world.order([{ choices: [{ sku: "DOOR-S-EU" }] }], { vat: true, country: "IT" });
    world.order([{ choices: [{ sku: "EYE-T-W" }] }], { store: "uk" });
    world.outbox.add([phone], { title: "t", body: "b" });
    const headers = { "x-api-key": world.settings.statusKey() };
    expect(await (await createApp(world).request("/api/status", { headers })).json()).toEqual({
      version: "test",
      openOrders: 2,
      readyOrders: 1,
      unsentMessages: 1,
      orders: [
        { id: 1, name: "Office", store: "eu", ready: true, available: 1, items: 1, total: 42.7, vatIncluded: true, currency: "EUR" },
        { id: 2, name: "Office", store: "uk", ready: false, available: 0, items: 1, total: 0, vatIncluded: false, currency: "GBP" },
      ],
      stores: [
        { store: "eu", lastReadAt: expect.any(String), nextCheckAt: expect.any(String), problem: null },
        { store: "uk", lastReadAt: null, nextCheckAt: null, problem: null },
      ],
    });
  });

  it("hides the details of a failure", async () => {
    const world = createWorld();
    const headers = { "x-api-key": world.settings.statusKey() };
    world.db.exec("DROP TABLE order_destinations; DROP TABLE item_choices; DROP TABLE order_items; DROP TABLE orders");
    const response = await createApp(world).request("/api/status", { headers });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("table");
  });
});
