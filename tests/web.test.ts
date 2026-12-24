import { beforeEach, describe, expect, it } from "vitest";
import { LOCK_ATTEMPTS } from "../src/access/lockout.js";
import { DAY, MINUTE } from "../src/clock.js";
import { loadAssets } from "../src/web/assets.js";
import { sentence } from "../src/web/view.js";
import { FakeAuthenticator } from "./support/authenticator.js";
import { ORIGIN, PASSWORD, Visitor, visibleText } from "./support/visitor.js";
import { createWorld, type World } from "./support/world.js";

const one = (sku: string, multiplier = 1) => ({ choices: [{ sku, multiplier }] });
const ITALY = { vat: true, country: "IT" };

let world: World;
let visitor: Visitor;

beforeEach(async () => {
  world = createWorld();
  world.order([]);
  await world.sync.round("eu", [], "timer");
  await world.tax.refresh("eu", "IT");
  visitor = new Visitor(world).signedIn();
});

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("access pages", () => {
  it("ask for a password at the first start, in the language of the browser", async () => {
    const fresh = createWorld();
    const guest = new Visitor(fresh);
    expect((await guest.get("/")).location).toBe("/setup");
    expect((await guest.get("/login")).location).toBe("/setup");
    expect((await guest.get("/setup", { "accept-language": "it-IT,it;q=0.9,en;q=0.8" })).text).toContain("Creazione della password");
    const italian = { "accept-language": "it" };
    expect(await guest.post("/setup", { password: PASSWORD, repeat: "different-password" }, italian)).toMatchObject({ status: 400 });
    expect((await guest.post("/setup", { password: "short", repeat: "short" }, italian)).text).toContain("troppo corta");
    expect(fresh.access.hasAdmin()).toBe(false);
    expect((await guest.post("/setup", { password: PASSWORD, repeat: PASSWORD }, italian)).location).toBe("/");
    expect((await guest.get("/", italian)).text).toContain("Nessun ordine aperto");
    expect((await guest.get("/", { "accept-language": "en-GB,en;q=0.9,it;q=0.8" })).text).toContain("No open orders");
    expect(fresh.settings.alertLocale()).toBe("it");
    const second = new Visitor(fresh);
    expect((await second.post("/setup", { password: "taken-over-now", repeat: "taken-over-now" })).location).toBe("/login");
    expect((await second.get("/setup")).location).toBe("/");
    expect(await fresh.access.matches(PASSWORD)).toBe(true);
  });

  it("keep every page closed without a session", async () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    const guest = new Visitor(world);
    for (const path of ["/", "/orders/new", `/orders/${id}`, `/orders/${id}/edit`, `/orders/${id}/add`, `/orders/${id}/share`, `/orders/${id}/export`, "/export", "/settings", "/nothing"]) {
      expect((await guest.get(path)).location, path).toBe("/login");
    }
    const posts = ["/orders/new", "/orders/import", `/orders/${id}/delete`, `/orders/${id}/share`, "/settings", "/settings/key", "/settings/password", "/settings/passkeys/options", "/stores/eu/check"];
    for (const path of posts) expect((await guest.post(path)).location, path).toBe("/login");
    expect(world.orders.get(id).state).toBe("open");
    expect(world.store.carts).toHaveLength(0);
  });

  it("sign in and out", async () => {
    const guest = new Visitor(world);
    expect((await guest.post("/login", { password: "wrong-password" })).status).toBe(401);
    expect((await guest.post("/login", { password: PASSWORD })).location).toBe("/");
    expect((await guest.get("/login")).location).toBe("/");
    expect((await guest.get("/")).status).toBe(200);
    const stolen = new Map(guest.cookies);
    expect((await guest.post("/logout")).location).toBe("/login");
    for (const [name, value] of stolen) guest.cookies.set(name, value);
    expect((await guest.get("/")).location).toBe("/login");
  });

  it("lock an address after five wrong passwords, also with the right one", async () => {
    const guest = new Visitor(world, { trustProxy: true });
    const from = (address: string) => ({ "x-forwarded-for": `1.2.3.4, ${address}` });
    for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt++) expect((await guest.post("/login", { password: "wrong-password" }, from("10.0.0.9"))).status).toBe(401);
    expect((await guest.post("/login", { password: PASSWORD }, from("10.0.0.9"))).status).toBe(429);
    expect((await guest.post("/login", { password: PASSWORD }, from("10.0.0.10"))).location).toBe("/");
  });

  it("do not believe the forwarded address unless told to", async () => {
    const guest = new Visitor(world);
    for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt++) await guest.post("/login", { password: "wrong-password" }, { "x-forwarded-for": `10.0.0.${attempt}` });
    expect((await guest.post("/login", { password: PASSWORD }, { "x-forwarded-for": "10.0.0.99" })).status).toBe(429);
  });

  it("mark the cookies secure only over HTTPS", async () => {
    const plain = new Visitor(world, {}, "http://192.0.2.1:8791");
    await plain.post("/login", { password: PASSWORD });
    const behindProxy = new Visitor(world, {}, "http://stocknock");
    await behindProxy.post("/login", { password: PASSWORD }, { "x-forwarded-proto": "https" });
    const direct = new Visitor(world);
    await direct.post("/login", { password: PASSWORD });
    const session = (from: Visitor) => from.setCookies.find((line) => line.startsWith("stocknock_session=")) ?? "";
    expect(session(plain)).toMatch(/HttpOnly; SameSite=Lax/);
    expect(session(plain)).not.toMatch(/Secure/);
    expect(session(behindProxy)).toMatch(/Secure/);
    expect(session(direct)).toMatch(/Secure/);
  });

  it("add a passkey, sign in with it and delete it", async () => {
    const key = new FakeAuthenticator();
    const asked = JSON.parse((await visitor.postJson("/settings/passkeys/options", {})).body) as { challenge: string };
    const response = key.register(asked.challenge, ORIGIN);
    expect((await visitor.postJson("/settings/passkeys", { name: "Laptop", response })).status).toBe(200);
    expect((await visitor.postJson("/settings/passkeys", { name: "Again", response })).status).toBe(400);
    const settings = await visitor.get("/settings");
    expect(settings.text).toContain("Passkey added");
    expect(settings.text).toContain("Laptop for stocknock.example.test, never used");

    const guest = new Visitor(world);
    expect((await guest.get("/login")).text).toContain("Use a passkey");
    const login = JSON.parse((await guest.postJson("/login/passkey/options", {})).body) as { challenge: string };
    expect((await guest.postJson("/login/passkey", { id: "nonsense" })).status).toBe(401);
    expect((await guest.postJson("/login/passkey", key.login(login.challenge, ORIGIN))).status).toBe(401);
    const again = JSON.parse((await guest.postJson("/login/passkey/options", {})).body) as { challenge: string };
    expect((await guest.postJson("/login/passkey", key.login(again.challenge, ORIGIN))).status).toBe(200);
    expect((await guest.get("/")).status).toBe(200);

    await visitor.post(`/settings/passkeys/${world.passkeys.list()[0]?.id ?? 0}/delete`);
    expect(world.passkeys.list()).toEqual([]);
  });
});

describe("protections", () => {
  it("send a strict policy with a fresh nonce, and no inline style", async () => {
    const { id } = world.order([one("DOOR-S-EU"), one("EYE-T-W")], ITALY);
    const nonces = new Set<string>();
    for (const path of ["/", `/orders/${id}`, `/orders/${id}/share`, "/settings"]) {
      const { headers, body } = await visitor.get(path);
      const nonce = /'nonce-([^']+)'/.exec(headers.get("content-security-policy") ?? "")?.[1] ?? "";
      nonces.add(nonce);
      expect(headers.get("content-security-policy")).toContain("default-src 'none'");
      expect(headers.get("cache-control")).toBe("no-store");
      expect(headers.get("strict-transport-security")).toBeNull();
      expect(body.match(/<script(?![^>]*nonce=)/g)).toBeNull();
      expect(body).toContain(`nonce="${nonce}"`);
      expect(body).not.toMatch(/\sstyle=|\son[a-z]+="/);
    }
    expect(nonces.size).toBe(4);
  });

  it("refuse a form sent by another site", async () => {
    const { id } = world.order([]);
    const refused = await visitor.post(`/orders/${id}/delete`, {}, { origin: "https://evil.example.test" });
    expect(refused.status).toBe(403);
    expect(refused.text).toContain("did not come from this page");
    expect(world.orders.get(id).id).toBe(id);
    const sameSite = { origin: "http://internal", "sec-fetch-site": "same-origin" };
    expect((await visitor.post(`/orders/${id}/delete`, {}, sameSite)).location).toBe("/");
  });

  it("write names as text, never as markup", async () => {
    const { id } = world.order([one("DOOR-S-EU")], { name: '<img src=x onerror="alert(1)">' });
    for (const path of ["/", `/orders/${id}`, `/orders/${id}/share`]) expect((await visitor.get(path)).body).not.toContain("<img src=x");
    expect((await visitor.get(`/orders/${id}/add?q=${encodeURIComponent('"><script>x</script>')}`)).body).not.toContain("<script>x");
  });

  it("refuse a body that is too big", async () => {
    const file = new File([new Uint8Array(5 * 1024 * 1024)], "big.json");
    const refused = await visitor.post("/orders/import", { back: "/settings", file }, { "content-length": String(5 * 1024 * 1024) });
    expect(refused.status).toBe(413);
    expect(refused.text).toContain("too big");
  });

  it("show a page and log the reason when something breaks", async () => {
    const { id } = world.order([one("DOOR-S-EU")], ITALY);
    world.db.exec("DROP TABLE tax_rates");
    const broken = await visitor.get(`/orders/${id}`);
    expect(broken.status).toBe(500);
    expect(broken.text).toContain("Something went wrong");
    expect(broken.text).not.toContain("tax_rates");
    expect(world.lines.some((line) => line.includes("request failed") && line.includes("tax_rates"))).toBe(true);
  });

  it("answer 404 for what does not exist", async () => {
    const { id } = world.order([]);
    const paths = ["/nothing", "/orders/999", "/orders/999/edit", "/orders/999/share", "/orders/999/export", `/orders/${id}/items/999`, "/orders/abc"];
    for (const path of paths) expect((await visitor.get(path)).status, path).toBe(404);
    expect((await visitor.post("/orders/999/delete")).status).toBe(404);
    expect((await visitor.post("/orders/999/purchase")).status).toBe(404);
    expect((await visitor.post("/stores/mars/check")).status).toBe(404);
  });
});

function everything(id: number): Record<string, string> {
  return Object.fromEntries(world.orders.get(id).items.map((item) => [`item-${item.id}`, String(item.quantity)]));
}

describe("order pages", () => {
  it("list the orders with their state and total", async () => {
    world.order([one("DOOR-S-EU"), one("EYE-T-W")], { name: "Clinic", ...ITALY });
    world.order([one("GATE-ONE-EU")], { name: "House" });
    const { text } = await visitor.get("/");
    expect(text).toContain("Clinic 1 of 2 available, next return 31 Dec 2026 Europe");
    expect(text).toContain("€261.08");
    expect(text).toContain("House Everything available");
    world.order([one("GATE-ONE-EU"), { ...one("EYE-T-W"), optional: true }], { name: "Cabin" });
    expect((await visitor.get("/")).text).toContain("Cabin Ready, 1 of 2 available");
    expect((await visitor.get("/?state=purchased")).text).toContain("No bought orders");
    expect((await visitor.get("/?state=strange")).text).toContain("Clinic");
  });

  it("create an order with the tax of its store", async () => {
    const create = (fields: Record<string, string>) => visitor.post("/orders/new", { name: "New", country: "", ...fields });
    expect((await create({ store: "eu", vat: "1" })).text).toContain("The country is needed for VAT");
    expect((await create({ store: "eu", vat: "1", country: "ZZ" })).status).toBe(400);
    expect((await create({ store: "eu", name: "  " })).status).toBe(400);
    const before = world.orders.list().length;
    const made = [await create({ store: "eu", vat: "1", country: "IT" }), await create({ store: "us", vat: "1", country: "IT" }), await create({ store: "uk", vat: "1" }), await create({ store: "nowhere" })];
    for (const { location } of made) expect(location).toMatch(/^\/orders\/\d+\/add$/);
    const taxes = world.orders.list().slice(before).map(({ store, vat, country }) => [store, vat, country]);
    expect(taxes).toEqual([["eu", true, "IT"], ["us", false, null], ["uk", true, "GB"], ["eu", false, null]]);
    await settled();
    expect(world.schedule.state("us").catalogReadAt).not.toBeNull();
  });

  it("start a new order from the last country chosen in Europe", async () => {
    const chosen = async () => /<option value="([A-Z]{2})" selected/.exec((await visitor.get("/orders/new")).body)?.[1] ?? null;
    expect(await chosen()).toBeNull();
    const { location } = await visitor.post("/orders/new", { name: "New", store: "eu", vat: "1", country: "IT" });
    expect(await chosen()).toBe("IT");
    await visitor.post("/orders/new", { name: "New", store: "uk", vat: "1" });
    await visitor.post("/orders/new", { name: "New", store: "eu" });
    expect(await chosen()).toBe("IT");
    await visitor.post(location?.replace("/add", "/edit") ?? "", { name: "New", country: "FR" });
    expect(await chosen()).toBe("FR");
    world.settings.remember("lastCountry", "ZZ");
    expect(await chosen()).toBeNull();
  });

  it("show items, prices, VAT and the last thirty days", async () => {
    const { id } = world.order(
      [{ ...one("GATE-ONE-EU"), quantity: 2 }, { choices: [{ sku: "EYE-T-W" }, { sku: "EYE-T-B" }] }, { ...one("EYE-T-W"), optional: true }, one("GHOST"), one("PATCH-100%")],
      { name: "Clinic", ...ITALY },
    );
    const { text, body } = await visitor.get(`/orders/${id}`);
    expect(text).toContain("In place of Eye Turret, White");
    expect(text).toContain("Sold out, expected back on 31 Dec 2026, optional");
    expect(text).toContain("Not found in the catalogue");
    expect(text).toContain("Quantity discount on the store");
    expect(text).toContain("Memory surcharge €90.00 VAT 22%");
    expect(text).toContain("Items without a price, not in the total: 1");
    expect(text).toContain("Availability, last 30 days");
    expect(body.match(/class="span-available"/g)?.length).toBeGreaterThan(1);
    expect(body).toMatch(/data-tip="Not available, 16:14, 17 Dec to now"/);
  });

  it("show how the price of what counts has moved, or that none has", async () => {
    const { id } = world.order([one("DOOR-S-EU"), { choices: [{ sku: "EYE-T-W" }, { sku: "EYE-T-B" }] }, one("GATE-ONE-EU")], ITALY);
    world.clock.advance(DAY);
    const still = await visitor.get(`/orders/${id}`);
    expect(still.text).toContain("Price changes Recorded since 22 Dec 2026 No price has changed");
    expect(still.body).not.toContain("price-step");
    const set = async (sku: string, price: number) => {
      Object.assign(world.store.variant(sku), { price, withSurcharges: price });
      world.clock.advance(DAY);
      await world.sync.round("eu", [], "timer");
    };
    await set("DOOR-S-EU", 3_000);
    await set("DOOR-S-EU", 4_200);
    await set("DOOR-S-EU", 3_900);
    await set("EYE-T-W", 9_900);
    world.clock.advance(DAY);
    const { body, text } = await visitor.get(`/orders/${id}`);
    const part = text.slice(text.indexOf("Price changes"));
    expect(part).toContain("Lowest Highest Today 1 Door Sensor Lowest €30.00 Highest €42.00 Today €39.00 22 Dec 2026 now Prices VAT excluded");
    expect(part).toMatch(/Item Date Before After Door Sensor 24 Dec 2026 €35\.00 €30\.00 Door Sensor 25 Dec 2026 €30\.00 €42\.00 Door Sensor 26 Dec 2026 €42\.00 €39\.00/);
    expect(part).not.toContain("Eye Turret");
    expect(body.match(/class="price-step"/g)).toHaveLength(7);
    expect(body).toMatch(/data-tip="€42\.00, 25 Dec 2026 to 26 Dec 2026"/);
    await set("EYE-T-B", 18_900);
    expect((await visitor.get(`/orders/${id}`)).text).toContain("2 Eye Turret, Black Lowest €179.00 Highest €189.00 Today €189.00");
    await set("EYE-T-B", 0);
    expect((await visitor.get(`/orders/${id}`)).text).toContain("2 Eye Turret, Black Lowest €179.00 Highest €189.00 Today –");
    world.orders.purchase(id);
    expect((await visitor.get(`/orders/${id}`)).text).not.toContain("Price changes");
  });

  it("say when the VAT rate was not read, and hide VAT where there is none", async () => {
    const france = world.order([one("DOOR-S-EU")], { vat: true, country: "FR" });
    expect((await visitor.get(`/orders/${france.id}`)).text).toContain("VAT rate not known yet");
    const states = world.order([one("DOOR-S-EU")], { store: "us" });
    const { text } = await visitor.get(`/orders/${states.id}`);
    expect(text).toContain("Prices taxes excluded");
    expect((await visitor.get(`/orders/${states.id}/edit`)).text).not.toContain("VAT");
  });

  it("edit name, VAT, alerts and destinations", async () => {
    const [phone, mail] = [await world.destinations.add({ name: "Phone", url: "json://a" }), await world.destinations.add({ name: "Mail", url: "json://b" })];
    const { id } = world.order([one("DOOR-S-EU")], ITALY);
    expect((await visitor.get(`/orders/${id}/edit`)).text).toContain("Send alerts to Phone Mail");
    const saved = await visitor.post(`/orders/${id}/edit`, { name: "Renamed", country: "IT", alerts: ["ready", "price"], destinations: [String(mail), "999"] });
    expect((await visitor.follow(saved)).text).toContain("Saved");
    expect(world.orders.get(id)).toMatchObject({ name: "Renamed", vat: false, country: "IT", alerts: { ready: true, items: false, restock: false, price: true } });
    expect(world.orders.destinationIds(id)).toEqual([mail]);
    expect(phone).not.toBe(mail);
    const refused = await visitor.post(`/orders/${id}/edit`, { name: "Renamed", vat: "1", country: "" });
    expect((await visitor.follow(refused)).text).toContain("The country is needed for VAT");
    expect((await visitor.follow(await visitor.post(`/orders/${id}/edit`, { name: "" }))).text).toContain("Some fields are not valid");
  });

  it("buy, archive, reopen and delete", async () => {
    const { id } = world.order([one("DOOR-S-EU")], { name: "Clinic" });
    expect((await visitor.post(`/orders/${id}/archive`)).location).toBe(`/orders/${id}`);
    expect((await visitor.get(`/orders/${id}`)).text).toContain("Only a bought order can be archived");
    const bought = await visitor.follow(await visitor.post(`/orders/${id}/purchase`, everything(id)));
    expect(bought.text).toContain("Bought on 22 Dec 2026");
    expect(bought.text).not.toContain("Availability, last 30 days");
    expect((await visitor.get(`/orders/${id}/edit`)).location).toBe(`/orders/${id}`);
    expect((await visitor.get(`/orders/${id}/add`)).location).toBe(`/orders/${id}`);
    expect((await visitor.follow(await visitor.post(`/orders/${id}/items`, { sku: "EYE-T-B", quantity: "1" }))).text).toContain("Only an open order can change");
    expect((await visitor.get("/?state=purchased")).text).toContain("Clinic Bought on 22 Dec 2026");
    await visitor.post(`/orders/${id}/archive`);
    expect((await visitor.get("/?state=archived")).text).toContain("Clinic");
    await visitor.post(`/orders/${id}/reopen`);
    expect(world.orders.get(id).state).toBe("open");
    await visitor.post(`/orders/${id}/purchase`, everything(id));
    const deleted = await visitor.post(`/orders/${id}/delete`);
    expect(deleted.location).toBe("/?state=purchased");
    expect((await visitor.follow(deleted)).text).toContain("Order deleted");
    expect((await visitor.get("/")).text).not.toContain("Order deleted");
    expect(() => world.orders.get(id)).toThrow();
  });

  it("buy in several goes, with the total of the whole order", async () => {
    const { id, items } = world.order([{ ...one("DOOR-S-EU"), quantity: 3 }, one("EYE-T-W")], { name: "Clinic", ...ITALY });
    const [sensors = 0, turret = 0] = items.map((item) => item.id);
    const before = await visitor.get(`/orders/${id}`);
    expect(before.text).not.toContain("Already bought");
    const form = await visitor.get(`/orders/${id}/purchase`);
    const presets = [...form.body.matchAll(/<input id="item-(\d+)"[^>]*max="(\d+)"[^>]*value="(\d+)"/g)].map(([, item, max, value]) => [Number(item), max, value]);
    expect(presets).toEqual([[sensors, "3", "3"], [turret, "1", "0"]]);

    const refused = await visitor.post(`/orders/${id}/purchase`, { [`item-${sensors}`]: "0", [`item-${turret}`]: "0" });
    expect((await visitor.follow(refused)).text).toContain("No item is marked as bought");
    expect((await visitor.follow(await visitor.post(`/orders/${id}/purchase`, { [`item-${sensors}`]: "4" }))).text).toContain("Some fields are not valid");

    const rest = await visitor.follow(await visitor.post(`/orders/${id}/purchase`, { [`item-${sensors}`]: "2", [`item-${turret}`]: "0" }));
    expect(rest.text).toContain("Marked as bought, the rest stays open");
    expect(rest.text).toMatch(/Already bought Bought on 22 Dec 2026 1 item €85\.40 Total of the whole order €\d+\.\d\d Prices VAT included/);
    const total = (text: string, label: string) => new RegExp(`${label} €([\\d.,]+)`).exec(text)?.[1];
    expect(total(rest.text, "Total of the whole order")).toBe(total(before.text, "Total"));

    const part = id + 1;
    const bought = await visitor.get(`/orders/${part}`);
    expect(bought.body).toContain(`href="/orders/${id}"`);
    expect(bought.text).toContain("Whole order");
    expect(bought.text).toContain("Put items back");
    const file = await visitor.get(`/orders/${id}/export`);
    const imported = await visitor.post("/orders/import", { back: "/orders/new", file: new File([file.body], "clinic.json") });
    expect(imported.location).toBe("/");
    expect(world.orders.parts(part + 1).map((order) => order.id)).toEqual([part + 2]);

    expect((await visitor.post(`/orders/${part}/reopen`)).location).toBe(`/orders/${id}`);
    expect(world.orders.get(id).items).toEqual(items);
    world.orders.purchase(id);
    expect((await visitor.get(`/orders/${id}/purchase`)).location).toBe(`/orders/${id}`);
    expect((await visitor.get(`/orders/${id}`)).text).toContain("Reopen");
  });

  it("export and import", async () => {
    const { id } = world.order([one("DOOR-S-EU")], { name: "Clinic" });
    const single = await visitor.get(`/orders/${id}/export`);
    expect(single.headers.get("content-disposition")).toBe(`attachment; filename="stocknock-order-${id}.json"`);
    const send = (content: string, back = "/orders/new") => visitor.post("/orders/import", { back, file: new File([content], "orders.json") });
    const imported = await send(single.body);
    expect(imported.location).toBe(`/orders/${id + 1}`);
    expect((await visitor.follow(imported)).text).toContain("Orders imported");
    const everything = await visitor.get("/export");
    expect((await send(everything.body)).location).toBe("/");
    expect((await visitor.follow(await send(single.body.replace("DOOR-S-EU", "GHOST")))).text).toContain("not found in the catalogue: GHOST");
    expect((await visitor.follow(await send("not json"))).text).toContain("The file is not JSON");
    const wrong = await send('{"format":"other"}', "/settings");
    expect(wrong.location).toBe("/settings");
    expect((await visitor.follow(wrong)).text).toContain("not a Stocknock export");
    expect((await visitor.post("/orders/import", { back: "https://evil.example.test" })).location).toBe("/");
  });

  it("start a check only when five minutes have passed", async () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    const early = await visitor.post("/stores/eu/check", { back: `/orders/${id}` });
    expect(early.location).toBe(`/orders/${id}`);
    expect((await visitor.follow(early)).text).toContain("Next check possible at 11:05");
    const requests = world.store.requests.length;
    world.clock.advance(5 * MINUTE);
    const started = await visitor.post("/stores/eu/check", { back: "//evil.example.test" });
    expect(started.location).toBe("/");
    await settled();
    expect(world.store.requests.length).toBeGreaterThan(requests);
    world.store.refuse = { status: 429 };
    world.clock.advance(20 * MINUTE);
    await world.next();
    expect((await visitor.get("/")).text).toContain("The store refused the last check");
  });

  it("reload by themselves, quickly while the store is being read", async () => {
    const delay = async (path: string) => Number(/data-reload-after="(\d+)"/.exec((await visitor.get(path)).body)?.[1]);
    expect(await delay("/")).toBeGreaterThan(10 * MINUTE);
    const reading = createWorld();
    const { id } = reading.order([]);
    const other = new Visitor(reading).signedIn();
    reading.watcher.isChecking = () => true;
    const waiting = await other.get(`/orders/${id}/add`);
    expect(waiting.text).toContain("The first check of a store takes about half a minute");
    expect(waiting.body).toContain('data-reload-after="4000"');
  });
});

describe("item pages", () => {
  it("search the catalogue and add", async () => {
    const { id } = world.order([]);
    expect((await visitor.get(`/orders/${id}`)).text).toContain("Items come from a search");
    expect((await visitor.get(`/orders/${id}/add`)).text).toContain("Search the catalogue");
    expect((await visitor.get(`/orders/${id}/add?q=eye`)).text).toContain("Eye Turret, White EYE-T-W Not available, €179.00");
    expect((await visitor.get(`/orders/${id}/add?q=nothing`)).text).toContain("Nothing found for nothing");
    const added = await visitor.post(`/orders/${id}/items`, { sku: "EYE-T-W", quantity: "3", q: "eye" });
    expect(added.location).toBe(`/orders/${id}/add?q=eye`);
    const after = await visitor.follow(added);
    expect(after.text).toContain("Added: Eye Turret, White");
    expect(after.text).toContain("€179.00, in the order");
    expect(world.orders.get(id).items).toMatchObject([{ quantity: 3, choices: [{ sku: "EYE-T-W" }] }]);
    expect((await visitor.follow(await visitor.post(`/orders/${id}/items`, { sku: "EYE-T-W", quantity: "0" }))).text).toContain("Some fields are not valid");
  });

  it("read a pasted list and add only what was recognised", async () => {
    const { id } = world.order([]);
    const list = "2 DOOR-S-EU\nhttps://eu.store.ui.com/eu/en/products/eye-turret\nhttps://uk.store.ui.com/uk/en/products/eye-turret\nwhat is this";
    const { text, body } = await visitor.post(`/orders/${id}/paste`, { list });
    expect(text).toContain("Lines recognised: 2");
    expect(text).toContain("Link of another store, United Kingdom");
    expect(text).toContain("Not found in the catalogue");
    expect(body).toContain('<option value="EYE-T-B">');
    expect((await visitor.post(`/orders/${id}/paste`, { list: "nope" })).text).not.toContain("Add to order");
    await visitor.post(`/orders/${id}/items`, { sku: ["DOOR-S-EU", "EYE-T-B"], quantity: ["2", "1"] });
    expect(world.orders.get(id).items.map(({ quantity, choices }) => [quantity, choices[0]?.sku])).toEqual([[2, "DOOR-S-EU"], [1, "EYE-T-B"]]);
    await visitor.post(`/orders/${id}/items`, { sku: ["GATE-ONE-EU", "EYE-T-B"], quantity: ["2", "x"] });
    expect(world.orders.get(id).items).toHaveLength(2);
  });

  it("change quantity, order and pieces of the accepted variants", async () => {
    const { id, items } = world.order([one("EYE-T-W")]);
    const path = `/orders/${id}/items/${items[0]?.id ?? 0}`;
    const choices = () => world.orders.get(id).items[0]?.choices;
    const fields = { quantity: "2", optional: "1" };
    expect((await visitor.get(path)).text).toContain("Variant of the same product Choose Black (EYE-T-B)");
    expect((await visitor.post(path, { ...fields, do: "accept", sku: "EYE-T-W", multiplier: "1", variant: "EYE-T-B" })).location).toBe(path);
    await visitor.post(path, { ...fields, do: "accept", sku: ["EYE-T-W", "EYE-T-B"], multiplier: ["1", "1"], other: "DOOR-S" });
    expect(choices()?.map(({ sku }) => sku)).toEqual(["EYE-T-W", "EYE-T-B", "DOOR-S-EU"]);
    const all = { sku: ["EYE-T-W", "EYE-T-B", "DOOR-S-EU"], multiplier: ["1", "1", "3"] };
    await visitor.post(path, { ...fields, ...all, do: "up-2" });
    expect(choices()).toEqual([{ sku: "EYE-T-W", multiplier: 1 }, { sku: "DOOR-S-EU", multiplier: 3 }, { sku: "EYE-T-B", multiplier: 1 }]);
    await visitor.post(path, { ...fields, ...all, do: "drop-1" });
    expect(choices()?.map(({ sku }) => sku)).toEqual(["EYE-T-W", "DOOR-S-EU"]);
    await visitor.post(path, { ...fields, ...all, do: "up-0" });
    expect(choices()?.map(({ sku }) => sku)).toEqual(all.sku);
    const saved = await visitor.post(path, { quantity: "5", sku: "EYE-T-W", multiplier: "1" });
    expect(saved.location).toBe(`/orders/${id}`);
    expect(world.orders.get(id).items[0]).toMatchObject({ quantity: 5, optional: false });
    await visitor.post(`${path}/delete`);
    expect(world.orders.get(id).items).toEqual([]);
  });

  it("say why a variant cannot be accepted", async () => {
    const { id, items } = world.order([one("DOOR-S-EU")]);
    const path = `/orders/${id}/items/${items[0]?.id ?? 0}`;
    const accept = async (other: string) => (await visitor.follow(await visitor.post(path, { do: "accept", quantity: "1", sku: "DOOR-S-EU", multiplier: "1", other }))).text;
    expect(await accept("https://eu.store.ui.com/eu/en/products/eye-turret")).toContain("the full SKU is needed");
    expect(await accept("https://uk.store.ui.com/uk/en/products/eye-turret")).toContain("Link of another store, United Kingdom");
    expect(await accept("GHOST")).toContain("Not found in the catalogue: GHOST");
    expect(await accept("")).toContain("Some fields are not valid");
    await accept("DOOR-S-EU");
    expect(world.orders.get(id).items[0]?.choices).toHaveLength(1);
    const ghost = world.order([one("GHOST")]);
    expect((await visitor.get(`/orders/${ghost.id}/items/${ghost.items[0]?.id ?? 0}`)).text).toContain("GHOST");
    await visitor.post(`/orders/${ghost.id}/purchase`, everything(ghost.id));
    expect((await visitor.get(`/orders/${ghost.id}/items/${ghost.items[0]?.id ?? 0}`)).location).toBe(`/orders/${ghost.id}`);
  });
});

describe("share page", () => {
  it("creates the cart only on request, once for every kind of prices", async () => {
    const { id } = world.order([one("DOOR-S-EU"), one("EYE-T-W")], ITALY);
    expect((await visitor.get(`/orders/${id}/share`)).text).toContain("Creating the cart on the store");
    expect(world.store.carts).toHaveLength(0);
    const gross = await visitor.post(`/orders/${id}/share`, { prices: "gross", locale: "en" });
    expect(gross.text).toContain("https://eu.store.ui.com/eu/en/checkout/cart-1");
    expect(gross.text).toContain("Door Sensor: €42.70");
    expect(gross.text).toContain("items held about seven minutes");
    const italian = await visitor.post(`/orders/${id}/share`, { prices: "none", locale: "it" });
    expect(italian.text).toContain("Carrello già pronto");
    expect(italian.text).not.toContain("€");
    expect(world.store.carts).toHaveLength(1);
  });

  it("explains a message without the cart link", async () => {
    const missing = world.order([one("EYE-T-W")]);
    expect((await visitor.post(`/orders/${missing.id}/share`)).text).toContain("nothing is available");
    const { id } = world.order([one("DOOR-S-EU")]);
    world.store.cartAnswer = () => ({ errors: [{ message: "changed" }] });
    expect((await visitor.post(`/orders/${id}/share`, { prices: "strange", locale: "xx" })).text).toContain("the store did not create it");
    await visitor.post(`/orders/${id}/purchase`, everything(id));
    expect((await visitor.post(`/orders/${id}/share`)).text).not.toContain("No cart link");
    expect((await visitor.get(`/orders/${world.order([]).id}/share`)).status).toBe(303);
  });

  it("offers only the prices the store can give", async () => {
    const { id } = world.order([one("DOOR-S-EU")], { store: "us" });
    const { text } = await visitor.get(`/orders/${id}/share`);
    expect(text).toContain("No prices Without taxes");
    expect(text).not.toContain("With VAT");
  });

  it("has one choice of prices, which the message and the link both follow", async () => {
    const { id } = world.order([one("DOOR-S-EU")], ITALY);
    const chosen = (body: string) => [...body.matchAll(/<input type="radio" name="prices" value="(\w+)" checked/g)].map((match) => match[1]);
    const before = await visitor.get(`/orders/${id}/share`);
    expect(before.body.match(/name="prices"/g)).toHaveLength(4);
    expect(chosen(before.body)).toEqual(["both"]);
    await visitor.post(`/orders/${id}/share`, { prices: "gross", locale: "en" });
    expect(world.sharedPages.of(id)).toBeNull();
    const created = await visitor.follow(await visitor.post(`/orders/${id}/shared-page`, { prices: "net", locale: "it" }));
    expect(created.body).toContain('<option value="it" selected');
    expect(chosen(created.body)).toEqual(["net"]);
    const token = world.sharedPages.of(id)?.token;
    const both = await visitor.post(`/orders/${id}/share`, { prices: "both", locale: "en" });
    expect(both.text).toContain("Door Sensor: €35.00 + VAT = €42.70");
    expect(world.sharedPages.of(id)).toEqual({ orderId: id, token, prices: "both" });
    expect(chosen((await visitor.get(`/orders/${id}/share`)).body)).toEqual(["both"]);
  });

  it("keeps the choice of a link while the rate is not known", async () => {
    const { id } = world.order([one("DOOR-S-EU")], { vat: true, country: "FR" });
    world.sharedPages.save(id, "gross");
    await visitor.post(`/orders/${id}/share`, { prices: "net", locale: "en" });
    expect(world.sharedPages.of(id)?.prices).toBe("gross");
  });
});

describe("settings page", () => {
  it("saves interval and language, never below five minutes", async () => {
    const saved = await visitor.follow(await visitor.post("/settings", { interval: "30", language: "it" }));
    expect(saved.text).toContain("Salvato");
    expect(saved.text).toContain("Minuti fra un controllo e l'altro");
    expect(world.settings.values()).toMatchObject({ intervalMinutes: 30, language: "it" });
    expect((await visitor.follow(await visitor.post("/settings", { interval: "1", language: "xx" }))).text).toContain("Alcuni campi non sono validi");
    expect(world.settings.values().intervalMinutes).toBe(30);
  });

  it("keeps every alert option off until it is turned on", async () => {
    const box = (name: string) => new RegExp(`<input type="checkbox" name="${name}"[^>]*>`).exec(body)?.[0] ?? "";
    let { body } = await visitor.get("/settings");
    expect(box("storeAlert")).not.toContain("checked");
    expect(box("quietHours")).not.toContain("checked");
    expect(box("dailySummary")).not.toContain("checked");
    const times = { storeAlertHours: "5", quietFrom: "23:00", quietTo: "07:30", summaryAt: "08:15", summaryAlsoAt: "" };
    const save = async (fields: Record<string, string>) => visitor.follow(await visitor.post("/settings/alerts", { ...times, ...fields }));
    ({ body } = await save({ storeAlert: "1", quietHours: "1", dailySummary: "1", summaryAlsoAt: "19:45" }));
    expect(visibleText(body)).toContain("Saved");
    expect(box("storeAlert")).toContain("checked");
    expect(box("quietHours")).toContain("checked");
    expect(box("dailySummary")).toContain("checked");
    expect(world.settings.values()).toMatchObject({ storeAlert: true, storeAlertHours: 5, quietHours: true, quietFrom: "23:00", quietTo: "07:30" });
    expect(world.settings.values()).toMatchObject({ dailySummary: true, summaryAt: "08:15", summaryAlsoAt: "19:45" });
    expect((await save({ storeAlertHours: "0" })).text).toContain("Some fields are not valid");
    expect((await save({ quietTo: "7:30" })).text).toContain("Some fields are not valid");
    expect((await save({ quietTo: "23:00" })).text).toContain("Quiet hours need two different times");
    expect(world.settings.values().storeAlert).toBe(true);
    await save({});
    expect(world.settings.values()).toMatchObject({ storeAlert: false, storeAlertHours: 5, quietHours: false, quietFrom: "23:00", dailySummary: false, summaryAlsoAt: "" });
  });

  it("says until when the messages wait, in red only after a failure", async () => {
    const phone = await world.destinations.add({ name: "Phone", url: "json://phone.test" });
    world.outbox.add([phone], { title: "t", body: "b" });
    world.outbox.add([phone], { title: "t", body: "b" });
    const line = async () => /<span class="([^"]*)">(Messages waiting[^<]*)</.exec((await visitor.get("/settings")).body)?.slice(1) ?? [];
    world.settings.save({ quietHours: true, quietFrom: "10:00", quietTo: "12:30" });
    expect(await line()).toEqual([expect.stringContaining("text-ink-2"), "Messages waiting: 2, until 12:30"]);
    world.settings.save({ quietTo: "13:00" });
    expect((await line())[1]).toBe("Messages waiting: 2, until 13:00");
    world.settings.save({ quietHours: false });
    world.notifier.failing = true;
    await world.outbox.deliver();
    expect(await line()).toEqual([expect.stringContaining("text-danger"), "Messages waiting: 2, connection refused"]);
  });

  it("follows the browser until a language is chosen, and alerts follow the browser that saved", async () => {
    const italian = { "accept-language": "it-IT,it;q=0.9" };
    const save = async (language: string) => visitor.follow(await visitor.post("/settings", { interval: "15", language }, italian));
    const titles = async () => [(await visitor.get("/settings", italian)).text, (await visitor.get("/settings")).text].map((text) => /Impostazioni|Settings/.exec(text)?.[0]);
    expect((await visitor.get("/settings")).body).toMatch(/<option value="automatic" selected[^>]*>\s*Automatic, from the browser/);
    expect(await titles()).toEqual(["Impostazioni", "Settings"]);
    expect(world.settings.alertLocale()).toBe("en");
    await save("automatic");
    expect(world.settings.alertLocale()).toBe("it");
    expect((await save("en")).text).toContain("Saved");
    expect(await titles()).toEqual(["Settings", "Settings"]);
    expect(world.settings.alertLocale()).toBe("en");
  });

  it("writes the file field in the language of the app, not of the browser", async () => {
    world.settings.save({ language: "it" });
    for (const path of ["/settings", "/orders/new"]) {
      const { body, text } = await visitor.get(path);
      expect(text, path).toContain("Scegli file Nessun file scelto File scelto");
      expect(body, path).toMatch(/<input id="file"[^>]*title="Scegli file"[^>]*opacity-0/);
    }
  });

  it("adds, tests and deletes a destination without showing its token", async () => {
    const add = async (name: string, url: string) => (await visitor.follow(await visitor.post("/settings/destinations", { name, url }))).text;
    expect((await visitor.get("/settings")).text).toContain("No destinations");
    expect(await add("Phone", "not an address")).toContain("Not an Apprise address");
    expect(await add("", "json://host/token-one")).toContain("The name is missing or too long");
    expect(await add("Phone", "strange://host/token-one")).toContain("Apprise refused the address");
    const added = await visitor.follow(await visitor.post("/settings/destinations", { name: "Phone", url: "json://host/token-one" }));
    expect(added.text).toContain("Phone json://***");
    expect(added.body).not.toContain("token-one");
    expect(await add("Phone", "json://host/token-two")).toContain("already a destination with this name");
    const id = world.destinations.list()[0]?.id ?? 0;
    expect((await visitor.follow(await visitor.post(`/settings/destinations/${id}/test`))).text).toContain("Test message sent to Phone");
    expect(world.notifier.sent).toHaveLength(1);
    world.notifier.failing = true;
    expect((await visitor.follow(await visitor.post(`/settings/destinations/${id}/test`))).text).toContain("Test message not sent: connection refused");
    world.outbox.add([id], { title: "t", body: "b" });
    await world.outbox.deliver();
    expect((await visitor.get("/settings")).text).toContain("Messages waiting: 1, connection refused");
    world.notifier.isSilent = true;
    expect((await visitor.follow(await visitor.post(`/settings/destinations/${id}/test`))).text).toContain("Test message not sent: Apprise gave no reason");
    expect(await add("Mail", "json://host/token-three")).toContain("Apprise gave no reason");
    expect(world.lines.filter((line) => line.includes("exit code 3"))).toHaveLength(2);
    world.clock.advance(MINUTE);
    await world.outbox.deliver();
    expect((await visitor.get("/settings")).text).toContain("Messages waiting: 1, Apprise gave no reason");
    await visitor.post(`/settings/destinations/${id}/delete`);
    expect(world.destinations.list()).toEqual([]);
    expect((await visitor.follow(await visitor.post(`/settings/destinations/${id}/test`))).text).toContain("It no longer exists");
  });

  it("adds this device, and says what is wrong with it", async () => {
    const subscription = JSON.stringify(world.pushService.subscription());
    const add = async (name: string, given = subscription) => (await visitor.follow(await visitor.post("/settings/destinations/device", { name, subscription: given }))).text;
    expect((await visitor.get("/settings")).body).toContain(`data-key="${world.push.publicKey()}"`);
    expect(await add("Phone", "{}")).toContain("The browser did not turn on the alerts");
    const added = await add("Phone");
    expect(added).toContain("Phone Browser, through Google");
    expect(added).not.toContain("phone-token");
    expect(await add("Tablet")).toContain("This device is already a destination");
    const id = world.destinations.list()[0]?.id ?? 0;
    const test = async () => (await visitor.follow(await visitor.post(`/settings/destinations/${id}/test`))).text;
    expect(await test()).toContain("Test message sent to Phone");
    expect(world.pushService.received[0]?.message).toEqual({ title: "Stocknock: test message", body: "Order alerts arrive here", path: "/" });
    world.pushService.gone.add("phone-token");
    expect(await test()).toContain("Test message not sent: The device no longer accepts alerts");
    world.pushService.refusal = { status: 403, text: "wrong key" };
    expect(await test()).toContain("Test message not sent: The push service did not take the message");
    expect(world.lines.join("")).toContain("answered 403 wrong key");
    expect(await new Visitor(world).post("/settings/destinations/device", { name: "Thief", subscription })).toMatchObject({ status: 303, location: "/login" });
  });

  it("tells a browser whether its alerts arrive, and takes its new subscription with what was waiting", async () => {
    const [before, after] = ["old-token", "new-token"].map((token) => world.pushService.subscription(token));
    const state = async (body: unknown) => JSON.parse((await visitor.postJson("/settings/destinations/device/state", body)).body) as { state: string; key: string };
    const id = world.destinations.addDevice({ name: "Phone", subscription: JSON.stringify(before) });
    expect(await state({ endpoint: before?.endpoint })).toEqual({ state: "listening", key: world.push.publicKey() });
    expect(await state({ endpoint: after?.endpoint })).toMatchObject({ state: "unknown" });
    world.pushService.gone.add("old-token");
    world.outbox.add([id], { title: "waiting", body: "b" });
    await world.outbox.deliver();
    expect(await state({ endpoint: before?.endpoint })).toMatchObject({ state: "gone" });
    const renew = "/settings/destinations/device/renew";
    const renewal = { endpoint: before?.endpoint, subscription: after };
    expect(await new Visitor(world).postJson(renew, renewal)).toMatchObject({ status: 303, location: "/login" });
    for (const wrong of [null, {}, { ...renewal, subscription: {} }, { ...renewal, endpoint: "nobody" }]) expect(await visitor.postJson(renew, wrong)).toMatchObject({ status: 400 });
    expect(await visitor.postJson(renew, renewal)).toMatchObject({ status: 200 });
    await settled();
    expect(world.pushService.received.map(({ token, message }) => [token, message.title])).toEqual([["new-token", "waiting"]]);
    expect(world.lines.join("")).toContain('"msg":"device renewed"');
    expect(world.lines.join("")).not.toMatch(/old-token|new-token/);
  });

  it("says on every page which destinations the alerts do not reach, but not to who is signed out", async () => {
    const id = await world.destinations.add({ name: "Mail", url: "json://mail.test" });
    world.destinations.addDevice({ name: "Phone", subscription: JSON.stringify(world.pushService.subscription()) });
    const order = world.order([one("DOOR-S-EU")]);
    const pages = ["/", "/orders/new", `/orders/${order.id}`, "/settings", "/nothing"];
    world.notifier.failing = true;
    world.outbox.add([id], { title: "t", body: "b" });
    for (const path of pages) expect((await visitor.get(path)).text, path).not.toContain("not reaching");
    await world.outbox.deliver();
    for (const path of pages) {
      const { text, body } = await visitor.get(path);
      expect(text, path).toContain("Alerts are not reaching Mail Alert destinations");
      expect(body, path).toContain('href="/settings#destinations"');
    }
    expect((await new Visitor(world).get("/login")).text).not.toContain("Mail");
    world.notifier.failing = false;
    world.clock.advance(MINUTE);
    await world.outbox.deliver();
    expect((await visitor.get("/")).text).not.toContain("not reaching");
  });

  it("changes the password and signs out the other devices", async () => {
    const other = new Visitor(world);
    await other.post("/login", { password: PASSWORD });
    const change = async (current: string, password: string, repeat = password) => (await visitor.follow(await visitor.post("/settings/password", { current, password, repeat }))).text;
    expect(await change(PASSWORD, "a-brand-new-password", "something-else")).toContain("The two passwords differ");
    expect(await change("wrong-password", "a-brand-new-password")).toContain("Wrong password");
    expect(await change(PASSWORD, "short")).toContain("too short or too long");
    expect(await change(PASSWORD, "a-brand-new-password")).toContain("other devices are signed out");
    expect((await other.get("/")).location).toBe("/login");
    for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt++) await change("wrong-password", "a-brand-new-password");
    expect(await change("a-brand-new-password", "yet-another-password")).toContain("Too many attempts");
  });

  it("renews the status key", async () => {
    const old = world.settings.statusKey();
    expect((await visitor.follow(await visitor.post("/settings/key"))).text).toContain("New key created");
    expect(world.settings.statusKey()).not.toBe(old);
    expect((await visitor.get("/api/status", { "x-api-key": old })).status).toBe(401);
  });

  it("shows a newer version in the footer", async () => {
    expect((await visitor.get("/settings")).text).not.toContain("is out");
    world.updates.newer = () => "2027.1.1";
    expect((await visitor.get("/settings")).text).toContain("Version 2027.1.1 is out");
  });
});

describe("files", () => {
  const assets = new Map([["app.css", { body: new TextEncoder().encode("a{}"), type: "text/css; charset=utf-8", etag: '"one"' }]]);

  it("are served without a session, with a long life only when versioned", async () => {
    const guest = new Visitor(world, { assets });
    const versioned = await guest.get("/assets/app.css?v=test");
    expect(versioned).toMatchObject({ status: 200, body: "a{}" });
    expect(versioned.headers.get("content-type")).toBe("text/css; charset=utf-8");
    expect(versioned.headers.get("cache-control")).toContain("immutable");
    expect((await guest.get("/assets/app.css")).headers.get("cache-control")).toBe("public, no-cache");
    expect((await guest.get("/assets/app.css", { "if-none-match": '"one"' })).status).toBe(304);
    for (const path of ["/assets/server.js", "/assets/..%2fserver.js", "/assets/"]) expect((await guest.get(path)).status, path).not.toBe(200);
    const manifest = JSON.parse((await guest.get("/manifest.webmanifest")).body) as { icons: { src: string }[] };
    const files = loadAssets("assets");
    for (const { src } of manifest.icons) expect(files.has(src.replace("/assets/", "")), src).toBe(true);
  });
});

describe("both languages", () => {
  it.each(["en", "it"] as const)("write every page without holes, in %s", async (language) => {
    world.settings.save({ language });
    const { id, items } = world.order([one("GATE-ONE-EU"), { choices: [{ sku: "EYE-T-W" }, { sku: "EYE-T-B" }] }, one("GHOST")], ITALY);
    const paths = ["/", "/?state=archived", "/orders/new", `/orders/${id}`, `/orders/${id}/edit`, `/orders/${id}/add?q=eye`, `/orders/${id}/items/${items[1]?.id ?? 0}`, `/orders/${id}/share`, `/orders/${id}/purchase`, "/settings", "/nothing"];
    for (const path of paths) {
      const { body, text } = await visitor.get(path);
      expect(body, path).toContain(`<html lang="${language}">`);
      expect(text, path).not.toMatch(/undefined|\[object|NaN|=>/);
    }
  });

  it("join parts as one sentence", () => {
    expect(sentence("sold out", null, "", "Optional")).toBe("Sold out, optional");
    expect(sentence("available", "US$179.00", "In the order")).toBe("Available, US$179.00, in the order");
    expect(sentence()).toBe("");
    expect(visibleText("<p>a &amp; b</p><script>x</script>")).toBe("a & b");
  });
});
