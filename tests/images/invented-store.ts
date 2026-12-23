import { readFileSync } from "node:fs";
import type { ItemInput } from "../../src/orders/model.js";
import type { Picture } from "../support/browser.js";
import type { FakeProduct } from "../support/fake-store.js";

interface DrawnProduct extends FakeProduct {
  drawing: string;
}

const PRODUCTS: DrawnProduct[] = [
  { slug: "rack-gateway", title: "Rack Gateway 10G", category: "all-cloud-gateways", drawing: "server", variants: [{ sku: "RG-10G-EU", price: 48_900, withSurcharges: 52_900 }] },
  { slug: "desk-gateway", title: "Desk Gateway", category: "all-cloud-gateways", drawing: "router", variants: [{ sku: "DG-1-EU", price: 19_900, withSurcharges: 21_400 }] },
  { slug: "rack-switch-24", title: "Rack Switch 24 PoE", category: "all-switching", drawing: "ethernet-port", variants: [{ sku: "RS-24P-EU", price: 39_900 }] },
  { slug: "shelf-switch-8", title: "Shelf Switch 8 PoE", category: "all-switching", drawing: "ethernet-port", variants: [{ sku: "SS-8P-EU", price: 10_900 }] },
  {
    slug: "ceiling-point",
    title: "Ceiling Access Point",
    category: "all-wifi",
    drawing: "wifi",
    variants: [
      { sku: "CAP-W", color: "White", price: 16_900 },
      { sku: "CAP-B", color: "Black", price: 16_900 },
    ],
  },
  { slug: "outdoor-point", title: "Outdoor Access Point", category: "all-wifi", drawing: "radio-tower", variants: [{ sku: "OAP-W", price: 21_900 }] },
  {
    slug: "turret-camera",
    title: "Turret Camera 4K",
    category: "all-physical-security",
    drawing: "cctv",
    variants: [
      { sku: "TC-4K-W", color: "White", price: 17_900 },
      { sku: "TC-4K-B", color: "Black", price: 17_900 },
    ],
  },
  { slug: "dome-camera", title: "Dome Camera", category: "all-physical-security", drawing: "camera", variants: [{ sku: "DC-1", price: 11_900 }] },
  { slug: "dome-camera-3", title: "Dome Camera, pack of 3", category: "all-physical-security", drawing: "camera", variants: [{ sku: "DC-3", price: 33_900 }] },
  { slug: "door-hub", title: "Door Hub", category: "all-door-access", drawing: "door-closed", variants: [{ sku: "DH-1-EU", price: 18_900 }] },
  { slug: "door-reader", title: "Door Reader", category: "all-door-access", drawing: "nfc", variants: [{ sku: "DR-1-W", price: 9_900 }] },
  { slug: "door-station", title: "Door Station", category: "all-door-access", drawing: "phone-call", variants: [{ sku: "DS-1", price: 26_900 }] },
  { slug: "relay-module", title: "Relay Module", category: "all-integrations", drawing: "cpu", variants: [{ sku: "RM-1", price: 2_900 }] },
  { slug: "patch-cable-3", title: "Patch Cable 3 m, pack of 10", category: "accessories-cables-dacs", drawing: "cable", variants: [{ sku: "PC-3-10", price: 3_900 }] },
];

export const INVENTED_PRODUCTS: FakeProduct[] = PRODUCTS.map(({ drawing: _, ...product }) => product);

export function drawingAt(url: URL): Picture {
  const slug = /([\w-]+)\.png$/.exec(url.searchParams.get("u") ?? "")?.[1];
  const drawing = PRODUCTS.find((product) => product.slug === slug)?.drawing;
  if (drawing === undefined) throw new Error(`No drawing for ${url.href}`);
  const svg = readFileSync(new URL(`../../node_modules/lucide-static/icons/${drawing}.svg`, import.meta.url), "utf8");
  return { type: "image/svg+xml", body: Buffer.from(svg.slice(svg.indexOf("<svg")).replace("currentColor", "#fff").replace('stroke-width="2"', 'stroke-width="1.5"')) };
}

const one = (sku: string, quantity = 1, more: Partial<ItemInput> = {}): ItemInput => ({ quantity, choices: [{ sku }], ...more });

export const INVENTED_ORDERS: { name: string; vat: boolean; items: ItemInput[] }[] = [
  {
    name: "Dental clinic, ground floor",
    vat: true,
    items: [
      one("RG-10G-EU"),
      one("RS-24P-EU"),
      one("CAP-W", 4),
      one("TC-4K-W", 6),
      { quantity: 1, choices: [{ sku: "DC-3" }, { sku: "DC-1", multiplier: 3 }] },
      one("DH-1-EU"),
      one("DR-1-W", 2),
      one("DS-1"),
      one("PC-3-10", 2, { optional: true }),
    ],
  },
  { name: "Seaside house", vat: true, items: [one("DG-1-EU"), one("SS-8P-EU"), one("CAP-B", 2), one("TC-4K-W", 3), one("OAP-W")] },
  { name: "Warehouse", vat: false, items: [one("DG-1-EU"), one("TC-4K-B", 4), one("SS-8P-EU", 2)] },
];

export const SOLD_OUT_AT_FIRST = ["RS-24P-EU", "TC-4K-W", "DC-1", "DH-1-EU", "DS-1", "CAP-B"];

export const LAST_DAYS: { daysAgo: number; sku: string; status: "Available" | "SoldOut"; restock?: string }[] = [
  { daysAgo: 27, sku: "DR-1-W", status: "SoldOut" },
  { daysAgo: 25, sku: "DS-1", status: "Available" },
  { daysAgo: 23, sku: "DR-1-W", status: "Available" },
  { daysAgo: 22, sku: "TC-4K-W", status: "Available" },
  { daysAgo: 21.5, sku: "DS-1", status: "SoldOut", restock: "2027-01-04" },
  { daysAgo: 19.4, sku: "RS-24P-EU", status: "Available" },
  { daysAgo: 15, sku: "CAP-W", status: "SoldOut" },
  { daysAgo: 14.1, sku: "CAP-W", status: "Available" },
  { daysAgo: 12, sku: "RS-24P-EU", status: "SoldOut" },
  { daysAgo: 9, sku: "DC-1", status: "Available" },
  { daysAgo: 8.2, sku: "RS-24P-EU", status: "Available" },
  { daysAgo: 6, sku: "DC-3", status: "SoldOut" },
  { daysAgo: 4, sku: "TC-4K-B", status: "SoldOut" },
  { daysAgo: 3.1, sku: "DH-1-EU", status: "Available" },
  { daysAgo: 2.3, sku: "RS-24P-EU", status: "SoldOut" },
  { daysAgo: 1.2, sku: "CAP-B", status: "Available" },
];

export const PRICE_CHANGES: { daysAgo: number; sku: string; price: number }[] = [
  { daysAgo: 30, sku: "PC-3-10", price: 3_500 },
  { daysAgo: 20, sku: "RG-10G-EU", price: 50_900 },
  { daysAgo: 16, sku: "TC-4K-W", price: 16_900 },
  { daysAgo: 12.4, sku: "PC-3-10", price: 4_200 },
  { daysAgo: 11, sku: "RG-10G-EU", price: 49_900 },
  { daysAgo: 5, sku: "PC-3-10", price: 3_900 },
  { daysAgo: 3, sku: "RG-10G-EU", price: 51_900 },
];
