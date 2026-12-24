import { beforeEach, describe, expect, it } from "vitest";
import { DAY } from "../src/clock.js";
import { openDatabase } from "../src/db/database.js";
import { MIGRATIONS } from "../src/db/migrations.js";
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
  it("shows the order to whoever has the link, and nothing that changes it", async () => {
    const id = boughtInPart();
    const page = await guest.get(await share(id, "gross"));
    expectPublic(page, 200);
    expect(page.body).toContain("<title>Shared page · Stocknock</title>");
    for (const text of ["Harbour office", "UniFi store Europe, checked at", "updates automatically", "Eye Turret", "Bought on"]) expect(page.text).toContain(text);
    expect(page.body).toContain('src="/assets/shared.js?v=test"');
    expect(guest.setCookies).toEqual([]);
  });

  it("puts the items under their state, what is missing first, and never gives a state to what was bought", async () => {
    const { id, items } = world.order([one("GATE-ONE-EU"), { quantity: 2, ...one("DOOR-S-EU") }, one("EYE-T-W"), { ...one("PATCH-100%"), optional: true }], { name: "Harbour office", ...ITALY });
    world.orders.purchase(id, new Map([[items[0]?.id ?? 0, 1]]));
    const path = await share(id, "net");
    const open = await guest.get(path);
    expect(open.text).toMatch(/2 of 3 available, next return 31 Dec 2026[\s\S]*Return announced or preorder\s*1 item[\s\S]*Eye Turret, White[\s\S]*Sold out, expected back on 31 Dec 2026[\s\S]*Available\s*2 items[\s\S]*Door Sensor[\s\S]*Patch Cable[\s\S]*Optional[\s\S]*Bought on[^<]*1 item[\s\S]*Gate One/);
    world.orders.purchase(id, new Map(items.slice(1).map((item) => [item.id, item.quantity])));
    const bought = await guest.get(path);
    expect(bought.text).toContain("4 items");
    expect(bought.text).not.toMatch(/Available|Sold out|Return announced|Checked at/);
    expect(bought.body).not.toContain('class="h-7');
  });

  it("gives the prices chosen: none, without VAT, or with VAT on every line", async () => {
    const id = boughtInPart();
    const none = await guest.get(await share(id, "none"));
    expectPublic(none, 200);
    expect(none.text).not.toMatch(CURRENCY);
    expect(none.text).not.toMatch(/VAT|Total/);
    const net = await guest.get(await share(id, "net"));
    expectPublic(net, 200);
    expect(net.text).toContain("€35.00");
    expect(net.text).toMatch(/Total, without VAT\s*€249\.00/);
    expect(net.text).not.toContain("With VAT");
    const gross = await guest.get(await share(id, "gross"));
    expectPublic(gross, 200);
    expect(gross.text).toContain("€42.70");
    expect(gross.text).not.toContain("€35.00");
    expect(gross.text).toMatch(/Total, with VAT\s*€303\.78/);
    expect(gross.text).not.toContain("Without VAT");
  });

  it("gives both prices side by side, with the VAT between the two totals", async () => {
    const { id } = world.order([{ quantity: 2, ...one("DOOR-S-EU") }, one("EYE-T-W")], ITALY);
    const both = await guest.get(await share(id, "both"));
    expectPublic(both, 200);
    expect(both.text).toMatch(/Without VAT\s*€249\.00\s*VAT 22%\s*€54\.78\s*With VAT\s*€303\.78/);
    expect(both.text).toMatch(/Door Sensor[\s\S]*€70\.00\s*€35\.00 each[\s\S]*€85\.40\s*€42\.70 each/);
  });

  it("offers no VAT for a store that gives no rate", async () => {
    await world.sync.round("us", [], "timer");
    const { id } = world.order([one("DOOR-S-EU")], { store: "us" });
    const page = await guest.get(await share(id, "both"));
    expect(page.text).toContain("Total, without taxes");
    expect(page.text).not.toContain("VAT");
    expect((await visitor.get(box(id))).body).not.toContain('value="both"');
  });

  it("falls back to prices without VAT when the rate is not known", async () => {
    const { id } = world.order([one("DOOR-S-EU")], { vat: true, country: "FR" });
    const page = await guest.get(await share(id, "gross"));
    expect(page.text).toMatch(/Total, without VAT\s*€35\.00/);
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

  it("ends when the order is archived, and does not come back when it is reopened", async () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    const other = world.order([one("EYE-T-W")]);
    const path = await share(id, "net");
    const kept = await share(other.id, "net");
    expect((await visitor.post(`/orders/${id}/archive`)).status).toBe(303);
    expect((await guest.get(path)).status).toBe(200);
    world.orders.purchase(id);
    await visitor.post(`/orders/${id}/archive`);
    expectPublic(await guest.get(path), 404);
    expect((await visitor.get(box(id))).text).toContain("Create link");
    await visitor.post(`/orders/${id}/reopen`);
    expectPublic(await guest.get(path), 404);
    expect((await guest.get(kept)).status).toBe(200);
  });

  it("follows the order: bought, deleted", async () => {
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

describe("cart of the shared page", () => {
  const cartOf = (id: number) => `${link(id)}/cart`;

  async function shared(items: Parameters<World["order"]>[0]): Promise<number> {
    const { id } = world.order(items, { name: "Harbour office", ...ITALY });
    await share(id, "both");
    return id;
  }

  it("is created when it is opened, and reused with the one of the message", async () => {
    const id = await shared([{ quantity: 2, ...one("DOOR-S-EU") }, one("EYE-T-W")]);
    const page = await guest.get(link(id));
    expectPublic(page, 200);
    expect(page.text).toContain("Open the cart");
    expect(page.body).toContain(`href="${cartOf(id)}"`);
    expect(world.store.carts).toHaveLength(0);
    const opened = await guest.get(cartOf(id));
    expect(opened.status).toBe(303);
    expect(opened.location).toBe("https://eu.store.ui.com/eu/en/checkout/cart-1");
    expect(opened.headers.get("cache-control")).toBe("no-store");
    expect(opened.headers.get("x-robots-tag")).toBe("noindex");
    expect(world.store.carts.map((items) => items.map(({ quantity }) => quantity))).toEqual([[2]]);
    await guest.get(cartOf(id));
    expect((await visitor.post(box(id))).text).toContain("/checkout/cart-1");
    expect(world.store.carts).toHaveLength(1);
    expect(world.lines.join("\n")).not.toContain(token(id));
  });

  it("is not offered with nothing to buy, and never asks the store for it", async () => {
    const soldOut = await shared([one("EYE-T-W")]);
    const bought = await shared([one("DOOR-S-EU")]);
    world.orders.purchase(bought);
    const requests = world.store.requests.length;
    for (const id of [soldOut, bought]) {
      expect((await guest.get(link(id))).body).not.toContain("/cart");
      expect((await guest.get(cartOf(id))).location).toBe(link(id));
    }
    expectPublic(await guest.get("/shared/wrong/cart"), 404);
    expectPublic(await guest.post(cartOf(bought)), 404);
    expect(world.store.requests).toHaveLength(requests);
  });

  it("says when the store did not create it, and leads back to the page", async () => {
    const id = await shared([one("DOOR-S-EU")]);
    world.store.cartAnswer = () => ({ errors: [{ message: "changed" }] });
    for (let visit = 0; visit < 3; visit += 1) {
      const refused = await guest.get(cartOf(id));
      expectPublic(refused, 503);
      expect(refused.text).toContain("The store did not create the cart");
      expect(refused.body).toContain(`href="${link(id)}"`);
      expect(refused.body).not.toContain("data-live");
    }
    expect(world.store.carts).toHaveLength(1);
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
    expect(world.sharedPages.of(id)?.prices).toBe("both");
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

  it("keeps the links made before both prices could be chosen", () => {
    const old = openDatabase(":memory:", MIGRATIONS.slice(0, 7));
    old.exec("INSERT INTO orders (id, name, store, vat, alerts, state, created_at) VALUES (1, 'Office', 'eu', 0, '{}', 'open', 0)");
    old.exec("INSERT INTO shared_pages (order_id, token, prices) VALUES (1, 'old-code', 'gross')");
    old.exec(MIGRATIONS[7] ?? "");
    old.exec("UPDATE shared_pages SET prices = 'both'");
    expect(old.prepare("SELECT order_id, token, prices FROM shared_pages").all().map((row) => ({ ...row }))).toEqual([{ order_id: 1, token: "old-code", prices: "both" }]);
    old.exec("DELETE FROM orders");
    expect(old.prepare("SELECT COUNT(*) AS n FROM shared_pages").get()?.n).toBe(0);
  });

  it("survives a restart", async () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    const path = await share(id, "net");
    world.clock.time += 30 * DAY;
    expect((await new Visitor(world.restart()).get(path)).status).toBe(200);
  });
});
