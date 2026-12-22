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

export function isStoreId(value: unknown): value is StoreId {
  return STORE_IDS.some((id) => id === value);
}

export function homeUrl(store: StoreId): string {
  return `${REGIONS[store].origin}/${store}/en`;
}

export function dataUrl(store: StoreId, buildId: string, path: PagePath): string {
  const [section = "", slug = ""] = path.split("/");
  const parameter = section === "category" ? "category" : "product";
  const query = new URLSearchParams({ store, language: "en", [parameter]: slug });
  return `${REGIONS[store].origin}/_next/data/${encodeURIComponent(buildId)}/${store}/en/${section}/${encodeURIComponent(slug)}.json?${query.toString()}`;
}

export function productUrl(store: StoreId, productSlug: string, variantSlug: string): string {
  return `${homeUrl(store)}/products/${encodeURIComponent(productSlug)}?${new URLSearchParams({ variant: variantSlug }).toString()}`;
}
