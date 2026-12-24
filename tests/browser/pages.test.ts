import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createAdaptorServer, type ServerType } from "@hono/node-server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { exportOrders } from "../../src/orders/transfer.js";
import { createApp } from "../../src/web/app.js";
import { loadAssets } from "../../src/web/assets.js";
import { Browser, pressed, type Page } from "../support/browser.js";
import { PASSWORD, Visitor } from "../support/visitor.js";
import { createWorld, type World } from "../support/world.js";

const assets = loadAssets(fileURLToPath(new URL("../../dist/public", import.meta.url)));
const EXPECTED = /status of 40[01]/;

let browser: Browser;
let world: World;
let server: ServerType;
let base: string;
let page: Page;
let isReachable: boolean;

beforeAll(async () => {
  browser = await Browser.start();
});

afterAll(() => browser.close());

beforeEach(async () => {
  world = createWorld();
  isReachable = true;
  const app = createApp(world, { assets });
  server = createAdaptorServer({ fetch: (request) => (isReachable ? app.fetch(request) : new Promise<Response>(() => undefined)) });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  page = await browser.page(base);
});

afterEach(async () => {
  await page.close();
  await new Promise((resolve) => server.close(resolve));
  expect(page.problems.filter((problem) => !EXPECTED.test(problem))).toEqual([]);
  expect(page.outside.filter((host) => host !== "images.svc.ui.com")).toEqual([]);
});

async function signIn(): Promise<void> {
  const { cookies } = new Visitor(world).signedIn();
  await page.send("Network.setCookie", { name: "stocknock_session", value: cookies.get("stocknock_session"), url: base });
}

async function readStore(): Promise<void> {
  world.order([], { name: "Reader" });
  await world.sync.round("eu", [], "timer");
  await world.tax.refresh("eu", "IT");
  world.orders.remove(1);
}

describe("access", () => {
  it("creates the password, adds a passkey and signs in with it", async () => {
    await page.send("WebAuthn.enable");
    const options = { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true };
    await page.send("WebAuthn.addVirtualAuthenticator", { options });

    await page.open(`${base}/`);
    expect(await page.address()).toBe("/setup");
    await page.fill({ password: PASSWORD, repeat: "another-password" });
    await page.submit(pressed("Create password"));
    expect(await page.text()).toContain("The two passwords differ");
    await page.fill({ password: PASSWORD, repeat: PASSWORD });
    await page.submit(pressed("Create password"));
    expect(await page.text()).toContain("No open orders");

    await page.open(`${base}/settings`);
    await page.fill({ "passkey-name": "Test key" });
    await page.submit(pressed("Add passkey"));
    expect(await page.text()).toMatch(/Passkey added[\s\S]*Test key/);
    await page.submit(pressed("Sign out"));
    expect(await page.address()).toBe("/login");
    await page.open(`${base}/orders/new`);
    expect(await page.address()).toBe("/login");
    await page.submit(pressed("Use a passkey"));
    expect(await page.address()).toBe("/");
    await page.open(`${base}/settings`);
    expect(await page.text()).toContain("last used on 22 Dec 2026");
  });

  it("says why there is no passkey button without HTTPS", async () => {
    new Visitor(world).signedIn();
    world.db.exec("INSERT INTO passkeys (credential_id, public_key, counter, transports, origin, name, created_at) VALUES ('x', x'00', 0, '[]', 'https://plain-http.test', 'Phone', 0)");
    const plain = base.replace("localhost", "plain-http.test");
    const visit = await browser.page(plain);
    await visit.open(`${plain}/login`);
    expect(await visit.text()).toContain("Passkeys need HTTPS, or localhost");
    expect(await visit.text()).not.toContain("Use a passkey");
    await visit.close();
    await page.open(`${base}/login`);
    expect(await page.text()).toContain("Use a passkey");
    expect(await page.text()).not.toContain("Passkeys need HTTPS");
  });
});

describe("alerts on this device", () => {
  const shown = "navigator.serviceWorker.ready.then((worker) => worker.getNotifications()).then((list) => list.map(({ title, body, data }) => ({ title, body, data })))";

  it("adds the device, says why it cannot, and shows an alert even when the app does not answer", async () => {
    await signIn();
    const key = world.push.publicKey();
    const subscription = JSON.stringify(world.pushService.subscription());
    const source = `PushManager.prototype.subscribe = ({ applicationServerKey }) => applicationServerKey === "${key}" ? Promise.resolve(${subscription}) : Promise.reject(new Error("wrong key"))`;
    await page.send("Page.addScriptToEvaluateOnNewDocument", { source });
    await page.open(`${base}/settings`);
    await page.fill({ "device-name": "Phone" });
    await page.run(pressed("Add this device"));
    await page.until("document.getElementById('device-problem').checkVisibility()");
    expect(await page.text()).toContain("The browser does not allow alerts from this page");

    await page.allow("notifications");
    await page.submit(pressed("Add this device"));
    expect(await page.text()).toMatch(/Saved[\s\S]*Phone[\s\S]*Browser, through Google/);

    await page.send("ServiceWorker.enable");
    await page.until("navigator.serviceWorker.ready.then(({ active }) => active.state === 'activated')");
    await vi.waitFor(() => expect(page.workers).not.toEqual([]));
    isReachable = false;
    const message = { title: "Office: everything is available", body: "Total €10.00", path: "/orders/1" };
    const deliverAndSee = async () => {
      await page.send("ServiceWorker.deliverPushMessage", { origin: base, registrationId: page.workers.at(-1), data: JSON.stringify(message) });
      await page.until(`${shown}.then(({ length }) => length > 0)`, 4_000);
    };
    await vi.waitFor(deliverAndSee, { timeout: 15_000 });
    expect((await page.run<unknown[]>(shown))[0]).toEqual({ title: message.title, body: message.body, data: { path: message.path } });
  });

  it("carries the images of the alerts inside the worker, with a policy that lets them show", async () => {
    const answer = await fetch(`${base}/sw.js`);
    const code = await answer.text();
    expect(code.match(/data:image\/png;base64,/g)).toHaveLength(2);
    expect(code).not.toContain("/assets/");
    expect(answer.headers.get("content-security-policy")).toBe("default-src 'none'; img-src data:");
  });

  describe("already added", () => {
    const fake = (tokens: string[]) => {
      const answers = Object.fromEntries(tokens.map((token) => [token, world.pushService.subscription(token)]));
      return `{
        const answers = ${JSON.stringify(answers)};
        const held = () => {
          const token = localStorage.getItem("fake-token");
          return token ? { ...answers[token], unsubscribe: async () => localStorage.removeItem("fake-token") } : null;
        };
        PushManager.prototype.getSubscription = async () => held();
        PushManager.prototype.subscribe = async () => {
          if (!held()) localStorage.setItem("fake-token", localStorage.getItem("fake-next"));
          return held();
        };
      }`;
    };
    const hold = (token: string, next = "") => page.run(`localStorage.setItem("fake-token", "${token}"); localStorage.setItem("fake-next", "${next}")`);
    const stateOf = (token: string) => world.destinations.deviceState(world.pushService.subscription(token).endpoint);
    const remembered = `localStorage.getItem("stocknock-device")`;

    beforeEach(async () => {
      await signIn();
      world.destinations.addDevice({ name: "Phone", subscription: JSON.stringify(world.pushService.subscription("first")) });
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: fake(["first", "second"]) });
      await page.allow("notifications");
      await page.open(`${base}/settings`);
      await page.run("navigator.serviceWorker.register('/sw.js').then(() => navigator.serviceWorker.ready).then(() => true)");
      await hold("first", "second");
      await page.open(`${base}/`);
      await page.until(`${remembered}?.endsWith("/first")`);
    });

    it("gets a new subscription when the service no longer knows the old one, and the alert that was waiting", async () => {
      world.pushService.gone.add("first");
      world.outbox.add([1], { title: "waiting", body: "b" });
      await world.outbox.deliver();
      await page.open(`${base}/`);
      await vi.waitFor(() => expect(world.pushService.received.map(({ token, message }) => [token, message.title])).toEqual([["second", "waiting"]]));
      await page.until("!document.body.innerText.includes('not reaching')");
      expect(await page.run(remembered)).toMatch(/second$/);
    });

    it("gets a new subscription when the browser lost it, before any alert", async () => {
      await hold("", "second");
      await page.open(`${base}/`);
      await vi.waitFor(() => expect([stateOf("first"), stateOf("second")]).toEqual(["unknown", "listening"]));
      expect(await page.text()).not.toMatch(/not reaching|no longer receives/);
    });

    it("says that the alerts stopped when it cannot, until the device is added again or deleted", async () => {
      await hold("", "second");
      await page.send("Page.addScriptToEvaluateOnNewDocument", { source: `Object.defineProperty(Notification, "permission", { get: () => "denied" })` });
      await page.open(`${base}/orders/new`);
      await page.until("document.querySelector('[data-device-lost]').checkVisibility()");
      expect(await page.text()).toContain("This device no longer receives alerts, it can be added again with the same name");
      expect(stateOf("first")).toBe("listening");

      await page.submit(pressed("Alert destinations"));
      expect(await page.address()).toBe("/settings");
      await page.fill({ "device-name": "Phone" });
      await page.submit(pressed("Add this device"));
      expect(await page.text()).toContain("Saved");
      expect([stateOf("first"), stateOf("second")]).toEqual(["unknown", "listening"]);
      await page.until(`${remembered}.endsWith("/second")`);
      expect(await page.text()).not.toContain("no longer receives");

      world.destinations.remove(1);
      await hold("");
      await page.open(`${base}/`);
      await page.until(`${remembered} === null`);
      expect(await page.text()).not.toContain("no longer receives");
    });
  });

  it("says what is needed without HTTPS", async () => {
    const plain = base.replace("localhost", "plain-http.test");
    const visit = await browser.page(plain);
    const { cookies } = new Visitor(world).signedIn();
    await visit.send("Network.setCookie", { name: "stocknock_session", value: cookies.get("stocknock_session"), url: plain });
    await visit.open(`${plain}/settings`);
    expect(await visit.text()).toContain("Alerts on this device need HTTPS");
    expect(await visit.text()).not.toContain("Add this device");
    await visit.close();
  });
});

describe("orders", () => {
  beforeEach(async () => {
    await readStore();
    await signIn();
  });

  it("asks only for the taxes of the chosen store", async () => {
    const hidden = () => page.run<boolean[]>("[...document.querySelectorAll('[data-needs-countries]')].map((field) => !field.checkVisibility())");
    await page.open(`${base}/orders/new`);
    expect(await hidden()).toEqual([false, false]);
    await page.fill({ store: "us" });
    expect(await hidden()).toEqual([true, true]);
    await page.fill({ store: "uk" });
    expect(await hidden()).toEqual([true, false]);
    await page.fill({ store: "eu", name: "Test order" });
    await page.submit(pressed("Create order"));
    expect(await page.text()).toContain("The country is needed for VAT");
    expect(await page.run("document.getElementById('name').value")).toBe("Test order");
    await page.fill({ country: "IT" });
    await page.submit(pressed("Create order"));
    expect(await page.address()).toMatch(/^\/orders\/\d+\/add$/);
  });

  it("searches while typing, adds in place and reads a pasted list", async () => {
    const { id } = world.order([]);
    await page.open(`${base}/orders/${id}/add`);
    await page.fill({ q: "turret" });
    await page.until("document.querySelectorAll('#results li').length === 2");
    expect(await page.address()).toBe(`/orders/${id}/add?q=turret`);
    await page.submit("document.querySelector('#results li button').click()");
    expect(await page.address()).toBe(`/orders/${id}/add?q=turret`);
    expect(await page.text()).toMatch(/Added: Eye Turret, Black[\s\S]*in the order/);
    await page.fill({ list: "2 DOOR-S-EU\nhttps://uk.store.ui.com/uk/en/products/door-sensor\nnot-a-sku" });
    await page.submit(pressed("Read the list"));
    expect(await page.text()).toMatch(/Lines recognised: 1[\s\S]*Link of another store, United Kingdom[\s\S]*Not found in the catalogue/);
    await page.submit(pressed("Add to order"));
    expect(world.orders.get(id).items).toHaveLength(2);
  });

  it("reorders the accepted variants, and Enter saves", async () => {
    const { id, items } = world.order([{ choices: [{ sku: "EYE-T-W" }] }]);
    await page.open(`${base}/orders/${id}/items/${items[0]?.id ?? 0}`);
    await page.fill({ variant: "EYE-T-B" });
    await page.submit("document.querySelector('button[value=accept]').click()");
    await page.submit("document.querySelector('button[value=up-1]').click()");
    expect(world.orders.get(id).items[0]?.choices.map(({ sku }) => sku)).toEqual(["EYE-T-B", "EYE-T-W"]);
    await page.run("(() => { const field = document.getElementById('quantity'); field.value = 7; field.focus(); })()");
    await page.enter();
    expect(await page.address()).toBe(`/orders/${id}`);
    expect(world.orders.get(id).items[0]?.quantity).toBe(7);
  });

  it("shows when an item was available under the pointer", async () => {
    const { id } = world.order([{ choices: [{ sku: "EYE-T-W" }] }]);
    await page.open(`${base}/orders/${id}`);
    await page.run("new Promise((settled) => { document.querySelector('.span-hit').scrollIntoView({ block: 'center' }); requestAnimationFrame(() => requestAnimationFrame(settled)); })");
    const spot = await page.run<{ x: number; y: number }>("(() => { const { right, top } = [...document.querySelectorAll('.span-hit')].at(-1).getBoundingClientRect(); return { x: right - 4, y: top + 12 }; })()");
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...spot });
    await page.until("!document.getElementById('tip').hidden");
    expect(await page.run("document.getElementById('tip').textContent")).toMatch(/^Not available, .* to now$/);
  });

  it("prepares the message by itself, changes it in place and copies it", async () => {
    const { id } = world.order([{ choices: [{ sku: "DOOR-S-EU" }] }], { vat: true, country: "IT" });
    const message = "document.getElementById('message').value";
    await page.open(`${base}/orders/${id}/share`);
    await page.until(`${message}.includes("/checkout/cart-1") && ${message}.includes("€35.00 + VAT = €42.70")`);
    await page.click("input[value=none]");
    await page.until(`!${message}.includes("€") && ${message}.includes("/checkout/cart-1")`);
    expect(world.store.carts).toHaveLength(1);
    await page.click("[data-copy=message]");
    await page.until("document.querySelector('[data-copy=message]').innerText.trim() === 'Copied'");
  });

  it("shares a page that follows the theme and the language of who opens it, with the cart as its only action", async () => {
    const { id } = world.order([{ choices: [{ sku: "DOOR-S-EU" }] }], { vat: true, country: "IT" });
    await page.open(`${base}/orders/${id}/share`);
    await page.until("document.getElementById('message') !== null");
    await page.submit("document.querySelector('[formaction]').click()");
    const link = await page.run<string>("document.getElementById('shared-link').value");
    expect(link).toBe(`${base}/shared/${world.sharedPages.of(id)?.token ?? ""}`);
    await page.click("[data-copy=shared-link]");
    await page.until("document.querySelector('[data-copy=shared-link]').innerText.trim() === 'Copied'");
    await page.until("document.getElementById('message')?.value.includes('€')");
    await page.click("input[value=none]");
    await page.until("!document.getElementById('message').value.includes('€')");
    expect(world.sharedPages.of(id)?.prices).toBe("none");
    expect(await page.run("document.getElementById('shared-link').value")).toBe(link);
    expect(world.store.carts).toHaveLength(1);
    await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
    await page.open(link);
    expect(await page.run("document.documentElement.classList.contains('dark')")).toBe(true);
    expect(await page.run("[...document.querySelectorAll('form, button, a[href^=\"/\"]')].map((element) => element.href)")).toEqual([`${link}/cart`]);
    expect(await page.run("[...document.querySelectorAll('script[src]')].map((script) => new URL(script.src).pathname)")).toEqual(["/assets/shared.js"]);
    expect(await page.text()).toMatch(/Office[\s\S]*Everything available[\s\S]*Door Sensor/);
    expect(await page.text()).not.toContain("€");
    await page.send("Emulation.setEmulatedMedia", { features: [] });
  });

  it("keeps a shared page up to date by itself, until it is no longer shared", async () => {
    const { id, items } = world.order([{ choices: [{ sku: "DOOR-S-EU" }] }, { choices: [{ sku: "EYE-T-W" }] }], { vat: true, country: "IT" });
    await world.next();
    world.sharedPages.save(id, "both");
    const link = `${base}/shared/${world.sharedPages.of(id)?.token ?? ""}`;
    await page.send("Page.addScriptToEvaluateOnNewDocument", {
      source: "{ const later = window.setTimeout; window.waits = []; window.setTimeout = (run, ms) => { window.waits.push(ms); return later(run, ms / 100); }; const ask = window.fetch; window.asked = 0; window.fetch = (...all) => { window.asked += 1; return ask(...all); }; }",
    });
    await page.open(link);
    expect(await page.text()).toContain("1 of 2 available");
    await page.run("document.querySelector('h1').dataset.kept = 'yes'");
    await page.until("asked >= 2");
    expect(await page.run("waits.every((ms) => ms === 30_000)")).toBe(true);
    expect(await page.run("document.querySelector('h1').dataset.kept")).toBe("yes");

    Object.assign(world.store.variant("EYE-T-W"), { status: "Available", restock: undefined });
    await world.next();
    await page.until("document.body.innerText.includes('Everything available')");
    world.orders.purchase(id, new Map(items.map(({ id: item }) => [item, 1])));
    await page.until("document.body.innerText.includes('Bought on') && !document.body.innerText.includes('available')");

    world.db.exec("ALTER TABLE tax_rates RENAME TO away");
    const before = await page.run<number>("asked");
    await page.until(`asked >= ${before + 3}`);
    expect(await page.text()).toContain("Bought on");
    world.db.exec("ALTER TABLE away RENAME TO tax_rates");

    world.sharedPages.remove(id);
    await page.until("document.body.innerText.includes('Page not found')");
    const last = await page.run<number>("asked");
    await page.run("new Promise((done) => { document.dispatchEvent(new Event('visibilitychange')); setTimeout(done, 100_000); })");
    expect(await page.run("asked")).toBe(last);
    expect(page.problems.splice(0).filter((problem) => !/status of (404|500)/.test(problem))).toEqual([]);
  });

  it("asks before deleting, and shows the notice once", async () => {
    const { id } = world.order([{ choices: [{ sku: "DOOR-S-EU" }] }]);
    await page.open(`${base}/orders/${id}`);
    await page.run(pressed("Delete order"));
    await page.run(pressed("Cancel"));
    expect(await page.run("document.querySelector('details[open]')")).toBeNull();
    expect(world.orders.get(id).id).toBe(id);
    await page.run(pressed("Delete order"));
    await page.submit("document.querySelector('details[open] form').requestSubmit()");
    expect(await page.text()).toMatch(/Order deleted[\s\S]*No open orders/);
    await page.open(`${base}/`);
    expect(await page.text()).not.toContain("Order deleted");
  });

  it("keeps the header in place between a short page and one that scrolls", async () => {
    const measured = () => page.run<{ scrolls: boolean; logo: number }>("({ scrolls: document.documentElement.scrollHeight > innerHeight, logo: document.querySelector('header a').getBoundingClientRect().x })");
    await page.open(`${base}/`);
    const short = await measured();
    await page.open(`${base}/settings`);
    const long = await measured();
    expect([short.scrolls, long.scrolls]).toEqual([false, true]);
    expect(long.logo).toBe(short.logo);
  });

  it("names the chosen file, and imports it", async () => {
    world.order([{ choices: [{ sku: "DOOR-S-EU" }] }], { name: "Lodge" });
    const folder = mkdtempSync(join(tmpdir(), "stocknock-file-"));
    const path = join(folder, "lodge.json");
    writeFileSync(path, JSON.stringify(exportOrders(world.orders.list())));
    const shown = () => page.run<string>("document.querySelector('[data-file]').parentElement.innerText.replace(/\\s+/g, ' ')");
    await page.open(`${base}/settings`);
    expect(await shown()).toBe("Choose file No file chosen");
    await page.run(pressed("Import"));
    await page.send("DOM.enable");
    const { root } = await page.send("DOM.getDocument");
    const { nodeId } = await page.send("DOM.querySelector", { nodeId: (root as { nodeId: number }).nodeId, selector: "#file" });
    await page.send("DOM.setFileInputFiles", { nodeId, files: [path] });
    await page.until("document.querySelector('[data-file-name]').textContent === 'lodge.json'");
    expect(await shown()).toBe("Choose file lodge.json");
    await page.submit(pressed("Import"));
    expect(await page.text()).toMatch(/Orders imported[\s\S]*Lodge/);
    rmSync(folder, { recursive: true });
  });

  it("says what is wrong with a field in the language of the app, not of the browser", async () => {
    world.settings.save({ language: "it" });
    const saying = async (id: string, button: string) => {
      await page.run(pressed(button));
      return page.run<string>(`document.getElementById("${id}").validationMessage`);
    };
    await page.open(`${base}/settings`);
    for (const [value, problem] of [["", "Questo campo è obbligatorio"], ["3", "Da 5 a 1440"], ["7.5", "Serve un numero intero"]] as const) {
      await page.fill({ interval: value });
      expect(await saying("interval", "Salva")).toBe(problem);
    }
    expect(await saying("file", "Importa")).toBe("Questo campo è obbligatorio");
    await page.fill({ interval: "30" });
    await page.submit(pressed("Salva"));
    expect(await page.text()).toContain("Salvato");
    expect(world.settings.values().intervalMinutes).toBe(30);
  });

  it("asks for a whole time when only the hour was typed", async () => {
    await page.open(`${base}/settings`);
    const saying = async () => {
      await page.run(`document.querySelector("#alert-options form button").click()`);
      return page.run<string>(`document.getElementById("quiet-from").validationMessage`);
    };
    await page.fill({ "quiet-from": "" });
    expect(await saying()).toBe("This field is required");
    await page.run(`document.getElementById("quiet-from").focus()`);
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "1", code: "Digit1", windowsVirtualKeyCode: 49, text: "1" });
    expect(await page.run(`document.getElementById("quiet-from").validity.badInput`)).toBe(true);
    expect(await saying()).toBe("This field is required");
    await page.fill({ "quiet-from": "21:15" });
    await page.submit(`document.querySelector("#alert-options form button").click()`);
    expect(await page.text()).toContain("Saved");
    expect(world.settings.values()).toMatchObject({ quietHours: false, quietFrom: "21:15" });
  });

  it("keeps the theme chosen by hand", async () => {
    const isDark = () => page.run<boolean>("document.documentElement.classList.contains('dark')");
    await page.open(`${base}/`);
    expect(await isDark()).toBe(false);
    await page.click("[data-theme-choice=dark]");
    expect(await isDark()).toBe(true);
    await page.open(`${base}/settings`);
    expect(await isDark()).toBe(true);
  });
});
