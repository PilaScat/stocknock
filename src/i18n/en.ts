import type { StoreId } from "../store/regions.js";
import { uiEn } from "./ui-en.js";

const storeNames: Record<StoreId, string> = { eu: "Europe", us: "United States", uk: "United Kingdom", ca: "Canada" };

export const en = {
  ui: uiEn,
  stores: storeNames,
  prices: {
    withVat: "VAT included",
    withoutVat: "VAT excluded",
    withoutTaxes: "taxes excluded",
    unknown: "no price",
  },
  status: {
    soldOut: "sold out",
    comingSoon: "coming soon",
    preorder: "preorder only",
    backorder: "on backorder",
    unlisted: "no longer in the catalogue",
    notInRegion: "not sold in this region",
    unavailable: "not available",
    unknown: "not found in the catalogue",
  },
  restockOn: (date: string) => `expected back on ${date}`,
  alerts: {
    ready: (order: string) => `${order}: everything is available`,
    readyWithout: (order: string, available: number, total: number) => `${order}: ready, ${available} of ${total} available`,
    notReady: (order: string) => `${order}: no longer complete`,
    progress: (order: string, available: number, total: number) => `${order}: ${available} of ${total} available`,
    priceChange: (order: string) => `${order}: price change`,
    available: (item: string) => `Available: ${item}`,
    gone: (item: string, status: string) => `No longer available: ${item}, ${status}`,
    unlisted: (item: string) => `Removed from the catalogue: ${item}`,
    preorder: (item: string) => `Preorder open: ${item}`,
    restockSet: (item: string, date: string) => `Expected back on ${date}: ${item}`,
    restockMoved: (item: string, from: string, to: string) => `Return moved from ${from} to ${to}: ${item}`,
    restockDropped: (item: string, from: string) => `Return date removed, it was ${from}: ${item}`,
    restockPassed: (item: string, date: string) => `Expected on ${date}, still not available: ${item}`,
    price: (item: string, from: string, to: string) => `From ${from} to ${to}: ${item}`,
    switched: (item: string, replaced: string, from: string, to: string) => `From ${from} to ${to}: ${item} in place of ${replaced}`,
    total: (total: string, basis: string) => `Total ${total}, ${basis}`,
    totalMoved: (from: string, to: string, basis: string) => `Total from ${from} to ${to}, ${basis}`,
  },
  storeAlerts: {
    lost: (store: string) => `UniFi store ${store}: not readable`,
    since: (time: string) => `Checks failing since ${time}, order alerts may be missing`,
    back: (store: string) => `UniFi store ${store}: readable again`,
    regular: (time: string) => `Checks working since ${time}`,
  },
  testMessage: { title: "Stocknock: test message", body: "Order alerts arrive here" },
  share: {
    heading: (order: string, store: string) => `${order}, UniFi store ${store}`,
    cart: "Cart ready to buy:",
    notInCart: (items: string) => `Not in the cart: ${items}`,
    optional: "optional",
    plusVat: (net: string, gross: string) => `${net} + VAT = ${gross}`,
    total: (total: string, basis: string) => `Total: ${total}, ${basis}`,
    optionalCounted: "Optional items are in the total",
    unpriced: "Items without a price are not in the total",
    dated: (date: string) => `Prices and availability of ${date}, shipping not included`,
    datedAvailability: (date: string) => `Availability of ${date}`,
  },
};

export type Copy = typeof en;
