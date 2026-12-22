import { z } from "zod";
import { REGIONS, STORE_IDS, type StoreId } from "../store/regions.js";

export const ORDER_STATES = ["open", "purchased", "archived"] as const;
export type OrderState = (typeof ORDER_STATES)[number];

const MAX_NAME = 120;
const MAX_QUANTITY = 9_999;
const MAX_CHOICES = 20;
export const MAX_ITEMS = 300;

export const alertsSchema = z.object({ ready: z.boolean(), items: z.boolean(), restock: z.boolean(), price: z.boolean() });
export type AlertToggles = z.infer<typeof alertsSchema>;
export const ALL_ALERTS: AlertToggles = { ready: true, items: true, restock: true, price: true };

export const choiceSchema = z.object({
  sku: z.string().trim().min(1).max(200),
  multiplier: z.number().int().min(1).max(MAX_QUANTITY).default(1),
});
export type Choice = z.output<typeof choiceSchema>;

export const itemInput = z.object({
  quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1),
  optional: z.boolean().default(false),
  choices: z
    .array(choiceSchema)
    .min(1)
    .max(MAX_CHOICES)
    .refine((choices) => new Set(choices.map(({ sku }) => sku)).size === choices.length, "The same SKU is there twice"),
});
export type ItemInput = z.input<typeof itemInput>;

const taxFields = { vat: z.boolean(), country: z.string().nullable() };

function hasTaxRate({ store, vat, country }: { store: StoreId; vat: boolean; country: string | null }): boolean {
  const { taxCountries } = REGIONS[store];
  return country === null ? !vat : taxCountries.includes(country);
}

export const orderFields = z.object({ name: z.string().trim().min(1).max(MAX_NAME), store: z.enum(STORE_IDS), ...taxFields });
export const orderInput = orderFields.refine(hasTaxRate, { path: ["country"], message: "The store has no VAT rate for this country" });
export type OrderInput = z.input<typeof orderInput>;

export interface OrderItem {
  id: number;
  quantity: number;
  optional: boolean;
  choices: Choice[];
}

export const purchaseSchema = z.object({
  at: z.number().int(),
  taxRate: z.number().nullable(),
  entries: z.array(
    z.object({
      store: z.enum(STORE_IDS),
      sku: z.string(),
      displaySku: z.string(),
      productSlug: z.string(),
      variantSlug: z.string(),
      variantId: z.string().nullable(),
      title: z.string(),
      variant: z.string().nullable(),
      imageUrl: z.url({ protocol: /^https$/ }).nullable(),
      currency: z.string().length(3).nullable(),
      price: z.number().int().nonnegative().nullable(),
      surcharge: z.number().int().nonnegative(),
      regularPrice: z.number().int().nonnegative().nullable(),
      quantityDiscount: z.boolean(),
      status: z.string(),
      restockOn: z.iso.date().nullable(),
      seenAt: z.number().int(),
    }),
  ),
});
export type Purchase = z.infer<typeof purchaseSchema>;

export interface Order {
  id: number;
  name: string;
  store: StoreId;
  state: OrderState;
  vat: boolean;
  country: string | null;
  alerts: AlertToggles;
  createdAt: number;
  purchase: Purchase | null;
  items: OrderItem[];
}
