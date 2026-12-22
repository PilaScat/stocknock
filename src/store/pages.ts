import { z } from "zod";
import { StoreError } from "../errors.js";
import { STORE_STATUSES } from "./status.js";

export const PARSER_VERSION = 1;

export interface CatalogEntry {
  sku: string;
  displaySku: string;
  productSlug: string;
  variantSlug: string;
  variantId: string | null;
  title: string;
  variant: string | null;
  imageUrl: string | null;
  currency: string | null;
  price: number | null;
  surcharge: number;
  regularPrice: number | null;
  quantityDiscount: boolean;
  status: string;
  restockOn: string | null;
  soldOutAt: number | null;
}

const money = z.object({ amount: z.number().int().nonnegative(), currency: z.string().length(3) });
const isoDate = z.string().refine((value) => !Number.isNaN(Date.parse(value)), "not a date");
const slug = z.string().min(1);

const discounts = z
  .array(z.object({ requirements: z.array(z.object({ minProductQty: z.number().nullish() })).nullish() }))
  .nullish();

const variantSchema = z.object({
  id: z.string().nullish(),
  sku: z.string().min(1),
  displaySku: z.string().nullish(),
  slug,
  status: z.enum(STORE_STATUSES),
  displayPrice: money.nullish(),
  displayPriceWithSurcharges: money.nullish(),
  displayRegularPrice: money.nullish(),
  optionValueIds: z.array(z.string()).nullish(),
  soldOutAt: isoDate.nullish(),
  restockEtaAt: isoDate.nullish(),
  campaignDiscounts: discounts,
  bundleDiscounts: discounts,
});

const productSchema = z.object({
  slug,
  title: z.string().min(1),
  options: z.array(z.object({ values: z.array(z.object({ id: z.string(), title: z.string() })) })).nullish(),
  thumbnail: z.object({ url: z.url({ protocol: /^https$/ }) }).nullish(),
  variants: z.array(variantSchema).min(1),
});

const categorySchema = z.object({
  pageProps: z.object({ subCategories: z.array(z.object({ products: z.array(productSchema) })).min(1) }),
});

const productPageSchema = z.object({
  pageProps: z.object({ collection: z.object({ products: z.array(productSchema).min(1) }) }),
});

const redirectSchema = z.object({ pageProps: z.object({ __N_REDIRECT: z.string() }) });

const taxSchema = z.object({
  pageProps: z.object({ countryTaxRate: z.object({ countryCode: z.string(), rate: z.number().min(0).lt(1) }).nullable() }),
});

const cartSchema = z.object({
  data: z.object({
    storefrontCreateCheckout: z.object({
      checkout: z.object({ id: z.string().regex(/^[\w-]+$/), items: z.array(z.object({ sku: z.string(), quantity: z.number().int() })) }),
    }),
  }),
});

export type Cart = z.infer<typeof cartSchema>["data"]["storefrontCreateCheckout"]["checkout"];

type Product = z.infer<typeof productSchema>;
type Variant = z.infer<typeof variantSchema>;

function parsed<T>(schema: z.ZodType<T>, body: unknown): T {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new StoreError("shape", `Unexpected page format at ${issue?.path.join(".") ?? "root"}: ${issue?.message ?? "unknown"}`);
}

function needsQuantity(list: Variant["campaignDiscounts"]): boolean {
  return (list ?? []).some((discount) => (discount.requirements ?? []).some((requirement) => (requirement.minProductQty ?? 0) > 1));
}

function pricesOf(variant: Variant): Pick<CatalogEntry, "currency" | "price" | "surcharge" | "regularPrice"> {
  const base = variant.displayPrice;
  if (!base || base.amount === 0) return { currency: base?.currency ?? null, price: null, surcharge: 0, regularPrice: null };
  const withSurcharges = variant.displayPriceWithSurcharges?.amount ?? base.amount;
  return {
    currency: base.currency,
    price: base.amount,
    surcharge: Math.max(0, withSurcharges - base.amount),
    regularPrice: variant.displayRegularPrice?.amount ?? null,
  };
}

function entryOf(product: Product, variant: Variant): CatalogEntry {
  const titles = new Map((product.options ?? []).flatMap((option) => option.values.map((value) => [value.id, value.title] as const)));
  const chosen = (variant.optionValueIds ?? []).flatMap((id) => titles.get(id) ?? []);
  return {
    sku: variant.sku,
    displaySku: variant.displaySku ?? variant.sku,
    productSlug: product.slug,
    variantSlug: variant.slug,
    variantId: variant.id ?? null,
    title: product.title,
    variant: chosen.length > 0 ? chosen.join(", ") : null,
    imageUrl: product.thumbnail?.url ?? null,
    ...pricesOf(variant),
    quantityDiscount: needsQuantity(variant.campaignDiscounts) || needsQuantity(variant.bundleDiscounts),
    status: variant.status,
    restockOn: variant.restockEtaAt?.slice(0, 10) ?? null,
    soldOutAt: variant.soldOutAt ? Date.parse(variant.soldOutAt) : null,
  };
}

function entriesOf(products: Product[]): CatalogEntry[] {
  const bySku = new Map(products.flatMap((product) => product.variants.map((variant) => [variant.sku, entryOf(product, variant)] as const)));
  return [...bySku.values()];
}

export function redirectIn(body: unknown): string | null {
  return redirectSchema.safeParse(body).data?.pageProps.__N_REDIRECT ?? null;
}

export function parseCategoryPage(body: unknown): CatalogEntry[] {
  const products = parsed(categorySchema, body).pageProps.subCategories.flatMap((section) => section.products);
  if (products.length === 0) throw new StoreError("shape", "The category has no products");
  return entriesOf(products);
}

export function parseProductPage(body: unknown): CatalogEntry[] {
  return entriesOf(parsed(productPageSchema, body).pageProps.collection.products);
}

export function parseCart(body: unknown): Cart {
  return parsed(cartSchema, body).data.storefrontCreateCheckout.checkout;
}

export function parseTaxRate(body: unknown, country: string): number {
  const found = parsed(taxSchema, body).pageProps.countryTaxRate;
  if (found?.countryCode !== country) {
    throw new StoreError("shape", `Asked the tax rate of ${country}, the store answered for ${found?.countryCode ?? "none"}`);
  }
  return found.rate;
}
