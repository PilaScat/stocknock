import { mkdirSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createAdaptorServer, type ServerType } from "@hono/node-server";
import { afterAll, beforeAll, expect, it } from "vitest";
import { DAY } from "../../src/clock.js";
import { createApp } from "../../src/web/app.js";
import { loadAssets } from "../../src/web/assets.js";
import { Browser, type Page } from "../support/browser.js";
import { Visitor } from "../support/visitor.js";
import { createWorld, type World } from "../support/world.js";
import { drawingAt, INVENTED_ORDERS, INVENTED_PRODUCTS, LAST_DAYS, PRICE_CHANGES, SOLD_OUT_AT_FIRST } from "./invented-store.js";

const FOLDER = fileURLToPath(new URL("../../docs/img/", import.meta.url));
const NOW = Date.parse("2026-12-22T13:27:00Z");

let browser: Browser;
let world: World;
let server: ServerType;
let base: string;

async function threeOrdersAndTheirMonth(): Promise<World> {
  const invented = createWorld({ version: "2026.12.1" });
  const { clock, store, orders } = invented;
  store.products = structuredClone(INVENTED_PRODUCTS);
  for (const sku of SOLD_OUT_AT_FIRST) store.variant(sku).status = "SoldOut";
  clock.time = NOW - 40 * DAY;
  for (const { name, vat, items } of INVENTED_ORDERS) orders.create({ name, store: "eu", vat, country: "IT" }, items);
  await invented.next();
  const changes = [
    ...LAST_DAYS.map(({ daysAgo, sku, ...values }) => ({ daysAgo, sku, values })),
    ...PRICE_CHANGES.map(({ daysAgo, sku, price }) => ({ daysAgo, sku, values: { price, withSurcharges: price } })),
  ].sort((a, b) => b.daysAgo - a.daysAgo);
  for (const { daysAgo, sku, values } of changes) {
    clock.time = NOW - daysAgo * DAY;
    Object.assign(store.variant(sku), { restock: undefined, ...values });
    await invented.next();
  }
  clock.time = NOW;
  await invented.next();
  return invented;
}

async function photograph(page: Page, name: string, width: number, height: number): Promise<void> {
  await page.run("Promise.all([document.fonts.ready, ...[...document.images].map((image) => image.decode().catch(() => undefined))]).then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))).then(() => true)");
  const { data } = await page.send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: await page.run<number>("scrollY"), width, height, scale: 1 } });
  writeFileSync(`${FOLDER}${name}.png`, Buffer.from(String(data), "base64"));
}

async function darkPage(width: number, height: number): Promise<Page> {
  const page = await browser.page(base, drawingAt);
  await page.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }] });
  await page.send("Emulation.setScrollbarsHidden", { hidden: true });
  return page;
}

beforeAll(async () => {
  mkdirSync(FOLDER, { recursive: true });
  browser = await Browser.start();
  world = await threeOrdersAndTheirMonth();
  const assets = loadAssets(fileURLToPath(new URL("../../dist/public", import.meta.url)));
  server = createAdaptorServer({ fetch: createApp(world, { assets }).fetch });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
});

it.each([
  { name: "orders", path: "/", ready: "true" },
  { name: "order", path: "/orders/1", ready: "true" },
  { name: "history", path: "/orders/1", ready: "(scrollTo(0, document.body.scrollHeight), true)" },
  { name: "share", path: "/orders/2/share", ready: 'document.querySelector("#message") !== null' },
])("$name", async ({ name, path, ready }) => {
  const page = await darkPage(1280, 800);
  const { cookies } = new Visitor(world);
  cookies.set("stocknock_session", world.access.openSession());
  await page.send("Network.setCookie", { name: "stocknock_session", value: cookies.get("stocknock_session"), url: base });
  await page.open(base + path);
  await page.until(ready);
  await photograph(page, name, 1280, 800);
  expect(page.problems).toEqual([]);
  await page.close();
});

it("social preview", async () => {
  const page = await darkPage(1280, 640);
  await page.open(`${pathToFileURL(FOLDER).href}social-preview.html`);
  await photograph(page, "social-preview", 1280, 640);
  expect(page.problems).toEqual([]);
  await page.close();
});
