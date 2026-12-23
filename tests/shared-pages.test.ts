import { beforeEach, describe, expect, it } from "vitest";
import { DAY } from "../src/clock.js";
import type { SharedPrices } from "../src/orders/share.js";
import { ORIGIN, Visitor, type Visit } from "./support/visitor.js";
import { createWorld, type World } from "./support/world.js";

const one = (sku: string, multiplier = 1) => ({ choices: [{ sku, multiplier }] });
const ITALY = { vat: true, country: "IT" };
const CURRENCY = /[€$£]|EUR|USD|GBP|CA\$/;

let world: World;
let visitor: Visitor;
let guest: Visitor;

beforeEach(async () => {
  world = createWorld();
  world.order([]);
  await world.sync.round("eu", [], "timer");
  await world.tax.refresh("eu", "IT");
  visitor = new Visitor(world).signedIn();
  guest = new Visitor(world);
});

const box = (id: number) => `/orders/${id}/share`;
const token = (id: number) => world.sharedPages.of(id)?.token ?? "";
const link = (id: number) => `/shared/${token(id)}`;
const withoutNonce = ({ body }: Visit) => body.replace(/nonce="[^"]*"/g, "");

async function share(id: number, prices: SharedPrices): Promise<string> {
  await visitor.post(`/orders/${id}/shared-page`, { prices });
  return link(id);
}

function expectPublic(visit: Visit, status: number): void {
  expect(visit.status).toBe(status);
  expect(visit.headers.get("cache-control")).toBe("no-store");
  expect(visit.headers.get("x-robots-tag")).toBe("noindex");
  expect(visit.body).not.toMatch(/\/orders|\/settings|\/login|<form|<button|app\.js|manifest|checkout|Version/);
  expect(visit.text).toContain("Not affiliated with Ubiquiti Inc.");
}

function boughtInPart(): number {
  const { id, items } = world.order([{ quantity: 2, ...one("DOOR-S-EU") }, one("EYE-T-W")], { name: "Harbour office", ...ITALY });
  world.orders.purchase(id, new Map([[items[0]?.id ?? 0, 1]]));
  return id;
}

describe("shared page", () => {
  it("shows the order to whoever has the link, and nothing to act on", async () => {
    const id = boughtInPart();
    const page = await guest.get(await share(id, "gross"));
    expectPublic(page, 200);
    expect(page.body).toContain("<title>Shared page · Stocknock</title>");
    for (const text of ["Harbour office", "UniFi store Europe", "Checked at", "Eye Turret", "Bought on", "Total of the whole order"]) expect(page.text).toContain(text);
    expect(guest.setCookies).toEqual([]);
  });

  it("gives the prices chosen: none, without VAT, or with VAT on every line", async () => {
    const id = boughtInPart();
    const none = await guest.get(await share(id, "none"));
    expectPublic(none, 200);
    expect(none.text).not.toMatch(CURRENCY);
    expect(none.text).not.toContain("Unit price");
    const net = await guest.get(await share(id, "net"));
    expectPublic(net, 200);
    expect(net.text).toContain("€35.00");
    expect(net.text).toContain("VAT excluded");
    const gross = await guest.get(await share(id, "gross"));
    expectPublic(gross, 200);
    expect(gross.text).toContain("€42.70");
    expect(gross.text).not.toContain("€35.00");
    expect(gross.text).toContain("VAT included");
  });

  it("falls back to prices without VAT when the rate is not known", async () => {
    const { id } = world.order([one("DOOR-S-EU")], { vat: true, country: "FR" });
    const page = await guest.get(await share(id, "gross"));
    expect(page.text).toContain("€35.00");
    expect(page.text).toContain("VAT excluded");
  });

  it("is the same page for who is signed in, in the language of the browser", async () => {
    const path = await share(boughtInPart(), "gross");
    world.settings.save({ language: "it" });
    visitor.cookies.set("stocknock_flash", encodeURIComponent(JSON.stringify({ tone: "info", text: "Left over" })));
    const asGuest = await guest.get(path);
    expect(withoutNonce(await visitor.get(path))).toBe(withoutNonce(asGuest));
    expect(visitor.cookies.has("stocknock_flash")).toBe(true);
    expect(asGuest.body).toContain('<html lang="en">');
    const italian = await guest.get(path, { "accept-language": "it-IT,it;q=0.9" });
    expect(italian.body).toContain('<html lang="it">');
    expect(italian.text).toContain("Store UniFi Europa");
  });

  it("answers with the same page outside the app for every other address", async () => {
    const id = boughtInPart();
    const path = await share(id, "net");
    for (const wrong of ["/shared", "/shared/", "/shared/wrong", `${path}x`, `${path}/more`]) expectPublic(await guest.get(wrong), 404);
    expectPublic(await visitor.get("/shared/wrong"), 404);
    expectPublic(await guest.post(path), 404);
    expectPublic(await guest.post("/shared/x", {}, { origin: "https://evil.example.test" }), 404);
    expect((await guest.get("/sharedx")).location).toBe("/login");
    expect(world.orders.get(id).name).toBe("Harbour office");
    const fresh = new Visitor(createWorld());
    expectPublic(await fresh.get("/shared/wrong"), 404);
  });

  it("hides the reason of a failure, and its code from the log", async () => {
    const id = boughtInPart();
    const path = await share(id, "net");
    world.db.exec("DROP TABLE tax_rates");
    const broken = await guest.get(path);
    expectPublic(broken, 500);
    expect(broken.text).toContain("may open again in a few minutes");
    const logged = world.lines.filter((line) => line.includes("request failed"));
    expect(logged).toHaveLength(1);
    expect(logged[0]).toContain("/shared/***");
    expect(world.lines.join("\n")).not.toContain(token(id));
  });

  it("follows the order: archived, reopened, emptied, deleted", async () => {
    const { id, items } = world.order([one("DOOR-S-EU")]);
    const path = await share(id, "net");
    world.orders.purchase(id, new Map([[items[0]?.id ?? 0, 1]]));
    const bought = await guest.get(path);
    expect(bought.text).toContain("Bought on");
    expect(bought.text).not.toContain("Checked at");
    world.orders.remove(id);
    expectPublic(await guest.get(path), 404);
    expect(world.sharedPages.secrets()).toEqual([]);
  });
});

describe("shared page box in Share", () => {
  it("creates, changes and deletes the link without a request to the store", async () => {
    const id = boughtInPart();
    const requests = world.store.requests.length;
    const before = await visitor.get(box(id));
    expect(before.text).toContain("Create link");
    expect(before.body).not.toContain('id="shared-link"');
    expect(world.sharedPages.of(id)).toBeNull();
    const created = await visitor.follow(await visitor.post(`/orders/${id}/shared-page`, { prices: "none" }));
    const first = token(id);
    expect(first).toMatch(/^[\w-]{32}$/);
    expect(created.body).toContain(`value="${ORIGIN}/shared/${first}"`);
    await visitor.post(`/orders/${id}/shared-page`, { prices: "net" });
    expect(world.sharedPages.of(id)).toEqual({ orderId: id, token: first, prices: "net" });
    await visitor.post(`/orders/${id}/shared-page/delete`);
    expectPublic(await guest.get(`/shared/${first}`), 404);
    await visitor.post(`/orders/${id}/shared-page`, { prices: "strange" });
    expect(world.sharedPages.of(id)?.prices).toBe("gross");
    expect(token(id)).not.toBe(first);
    await guest.get(link(id));
    expect(world.store.requests).toHaveLength(requests);
    expect(world.store.carts).toHaveLength(0);
  });

  it("still opens for a shared order without items, so the link can be deleted", async () => {
    const { id, items } = world.order([one("DOOR-S-EU")]);
    const path = await share(id, "net");
    world.orders.removeItem(id, items[0]?.id ?? 0);
    expect((await guest.get(path)).text).toContain("No items");
    expect((await visitor.get(`/orders/${id}`)).body).toContain(`href="${box(id)}"`);
    const page = await visitor.get(box(id));
    expect(page.status).toBe(200);
    expect(page.body).not.toContain("data-share-form");
    await visitor.post(`/orders/${id}/shared-page/delete`);
    expect((await visitor.get(box(id))).status).toBe(303);
    expect((await visitor.get(`/orders/${id}`)).body).not.toContain(`href="${box(id)}"`);
  });

  it("is closed without a session, and its codes stay out of the export", async () => {
    const id = boughtInPart();
    await share(id, "net");
    expect((await guest.post(`/orders/${id}/shared-page`)).location).toBe("/login");
    expect((await guest.post(`/orders/${id}/shared-page/delete`)).location).toBe("/login");
    expect((await visitor.post("/orders/999/shared-page")).status).toBe(404);
    for (const path of [`/orders/${id}/export`, "/export"]) expect((await visitor.get(path)).body).not.toContain(token(id));
  });

  it("writes the link with the public address, when there is one", async () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    await share(id, "net");
    const save = async (publicAddress: string) => visitor.follow(await visitor.post("/settings/shared-pages", { publicAddress }));
    const shown = async () => /id="shared-link"[^>]*value="([^"]*)"/.exec((await visitor.get(box(id))).body)?.[1];
    expect(world.settings.values().publicAddress).toBe("");
    expect((await save(" https://orders.example.com:8443/ ")).text).toContain("Saved");
    expect(await shown()).toBe(`https://orders.example.com:8443${link(id)}`);
    for (const wrong of ["orders.example.com", "ftp://orders.example.com", "https://orders.example.com/shared", "https://a@b", "https://", "javascript:alert(1)"]) {
      expect((await save(wrong)).text, wrong).toContain("The public address has only the site");
    }
    expect(await shown()).toContain("https://orders.example.com:8443/");
    await save("");
    expect(await shown()).toBe(`${ORIGIN}${link(id)}`);
    const plain = new Visitor(world, {}, "http://192.0.2.10:8791");
    plain.cookies.set("stocknock_session", visitor.cookies.get("stocknock_session") ?? "");
    expect((await plain.get(box(id), { host: "192.0.2.10:8791" })).body).toContain(`value="http://192.0.2.10:8791${link(id)}"`);
  });

  it("survives a restart", async () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    const path = await share(id, "net");
    world.clock.time += 30 * DAY;
    expect((await new Visitor(world.restart()).get(path)).status).toBe(200);
  });
});
