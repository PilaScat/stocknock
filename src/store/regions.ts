export const STORE_IDS = ["eu", "us", "uk", "ca"] as const;
export type StoreId = (typeof STORE_IDS)[number];

export interface Region {
  id: StoreId;
  origin: string;
  currency: string;
  taxCountries: readonly string[];
}

const EU_COUNTRIES = [
  "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE",
  "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
] as const;

export const REGIONS: Readonly<Record<StoreId, Region>> = {
  eu: { id: "eu", origin: "https://eu.store.ui.com", currency: "EUR", taxCountries: EU_COUNTRIES },
  us: { id: "us", origin: "https://store.ui.com", currency: "USD", taxCountries: [] },
  uk: { id: "uk", origin: "https://uk.store.ui.com", currency: "GBP", taxCountries: ["GB"] },
  ca: { id: "ca", origin: "https://ca.store.ui.com", currency: "CAD", taxCountries: [] },
};

export const CATEGORIES = [
  "all-cloud-gateways",
  "all-switching",
  "all-wifi",
  "all-physical-security",
  "all-door-access",
  "all-integrations",
  "accessories-cables-dacs",
] as const;

export type PagePath = `category/${string}` | `products/${string}`;

export const CATEGORY_PATHS: readonly PagePath[] = CATEGORIES.map((slug) => `category/${slug}` as const);

const PARAMETERS: Readonly<Record<string, string>> = { category: "category", collections: "collection", products: "product" };
const PRODUCT_PAGE = /^\/([a-z]{2})\/en\/((?:category\/[\w-]+\/)?(?:collections\/[\w-]+\/)?products\/([\w-]+))$/;

export function isProductPath(path: PagePath): boolean {
  return /(^|\/)products\//.test(path);
}

export function sameProductPath(store: StoreId, path: PagePath, address: string): PagePath | null {
  const [, region, target, slug] = PRODUCT_PAGE.exec(address) ?? [];
  return region === store && isProductPath(path) && path.endsWith(`/${slug}`) ? (target as PagePath) : null;
}

export function isStoreId(value: unknown): value is StoreId {
  return STORE_IDS.some((id) => id === value);
}

export function homeUrl(store: StoreId): string {
  return `${REGIONS[store].origin}/${store}/en`;
}

export function dataUrl(store: StoreId, buildId: string, path: PagePath): string {
  const parts = path.split("/");
  const query = new URLSearchParams({ store, language: "en" });
  for (const [index, section] of parts.entries()) {
    const parameter = PARAMETERS[section];
    if (index % 2 === 0 && parameter) query.set(parameter, parts[index + 1] ?? "");
  }
  return `${REGIONS[store].origin}/_next/data/${encodeURIComponent(buildId)}/${store}/en/${parts.map(encodeURIComponent).join("/")}.json?${query.toString()}`;
}

export const CART_API = "https://ecomm.svc.ui.com/graphql";

export function cartUrl(store: StoreId, cartId: string): string {
  return `${homeUrl(store)}/checkout/${encodeURIComponent(cartId)}`;
}

export function productUrl({ store, productSlug, variantSlug }: { store: StoreId; productSlug: string; variantSlug: string }): string {
  return `${homeUrl(store)}/products/${encodeURIComponent(productSlug)}?${new URLSearchParams({ variant: variantSlug }).toString()}`;
}
