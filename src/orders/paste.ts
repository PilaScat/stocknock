import type { Catalog, CatalogItem } from "../store/catalog.js";
import { isStoreId, type StoreId } from "../store/regions.js";

export type PastedLine =
  | { kind: "found"; text: string; quantity: number; item: CatalogItem }
  | { kind: "choose"; text: string; quantity: number; items: CatalogItem[] }
  | { kind: "otherStore"; text: string; store: StoreId }
  | { kind: "unknown"; text: string };

const STORE_HOST = /^(?:[a-z]{2}\.)?store\.ui\.com$/;
const MAX_LINES = 300;
const QUANTITY_FIRST = /^(\d{1,4})\s*[x×*]?\s+(.+)$/i;
const QUANTITY_LAST = /^(.+?)(?:\s*[,;\t]\s*[x×*]?|\s+[x×*]?\s*)(\d{1,4})$/i;

export function readPasted(catalog: Catalog, store: StoreId, text: string): PastedLine[] {
  const lines = text.split(/\r?\n/).map((line) => line.trim());
  return lines.filter(Boolean).slice(0, MAX_LINES).map((line) => readLine(catalog, store, line));
}

function readLine(catalog: Catalog, store: StoreId, text: string): PastedLine {
  const whole = matched(catalog, store, text, text, 1);
  if (whole.kind !== "unknown") return whole;
  const first = QUANTITY_FIRST.exec(text);
  const last = QUANTITY_LAST.exec(text);
  const readings = [
    [first?.[2], first?.[1]],
    [last?.[1], last?.[2]],
  ];
  for (const [name, quantity] of readings) {
    if (name === undefined || Number(quantity) < 1) continue;
    const reading = matched(catalog, store, text, name.trim(), Number(quantity));
    if (reading.kind !== "unknown") return reading;
  }
  return { kind: "unknown", text };
}

function matched(catalog: Catalog, store: StoreId, text: string, name: string, quantity: number): PastedLine {
  const link = readLink(name);
  if (link && link.store !== store) return { kind: "otherStore", text, store: link.store };
  const items = link ? linked(catalog, link) : catalog.named(store, name);
  const [item, ...others] = items;
  if (item === undefined) return { kind: "unknown", text };
  return others.length === 0 ? { kind: "found", text, quantity, item } : { kind: "choose", text, quantity, items };
}

interface StoreLink {
  store: StoreId;
  product: string;
  variant: string | null;
}

function readLink(text: string): StoreLink | null {
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || !STORE_HOST.test(url.hostname)) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const product = parts[parts.indexOf("products") + 1];
  const store = parts[0];
  if (!parts.includes("products") || product === undefined || !isStoreId(store)) return null;
  return { store, product, variant: url.searchParams.get("variant") };
}

function linked(catalog: Catalog, { store, product, variant }: StoreLink): CatalogItem[] {
  const variants = catalog.ofProduct(store, product);
  const exact = variants.filter(({ variantSlug }) => variantSlug === variant);
  return exact.length > 0 ? exact : variants;
}
