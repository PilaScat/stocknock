import { createHash } from "node:crypto";
import { CART_API, CATEGORIES } from "../../src/store/regions.js";
import type { FakeClock } from "./fake-clock.js";

export interface FakeVariant {
  sku: string;
  status?: string;
  price?: number;
  withSurcharges?: number;
  regular?: number;
  color?: string;
  restock?: string;
  soldOutAt?: string;
  minProductQty?: number;
}

export interface FakeProduct {
  slug: string;
  title: string;
  category: (typeof CATEGORIES)[number] | null;
  movedTo?: string;
  variants: FakeVariant[];
}

export interface CartRequest {
  storeProductVariantId: string;
  quantity: number;
}

export interface SeenRequest {
  at: number;
  url: URL;
  headers: Headers;
  status: number;
}

const money = (amount: number | undefined, currency: string) => (amount === undefined ? null : { amount, currency });

export function rawProduct(product: FakeProduct, currency = "EUR"): Record<string, unknown> {
  return {
    slug: product.slug,
    title: product.title,
    options: [{ title: "Color", values: product.variants.flatMap(({ color }) => (color ? [{ id: `color-${color}`, title: color }] : [])) }],
    thumbnail: { url: `https://cdn.example.test/${product.slug}.png` },
    variants: product.variants.map((variant) => ({
      id: `id-${variant.sku}`,
      sku: variant.sku,
      displaySku: variant.sku.replace(/-EU$/, ""),
      slug: variant.sku.toLowerCase(),
      status: variant.status ?? "Available",
      displayPrice: money(variant.price ?? 10_000, currency),
      displayPriceWithSurcharges: money(variant.withSurcharges ?? variant.price ?? 10_000, currency),
      displayRegularPrice: money(variant.regular, currency),
      optionValueIds: variant.color ? [`color-${variant.color}`] : [],
      soldOutAt: variant.soldOutAt ?? null,
      restockEtaAt: variant.restock ?? null,
      campaignDiscounts: variant.minProductQty ? [{ requirements: [{ minProductQty: null }, { minProductQty: variant.minProductQty }] }] : [],
      bundleDiscounts: [],
    })),
  };
}

export class FakeStore {
  buildId = "build-1";
  products: FakeProduct[];
  refuse: { status: number; headers?: Record<string, string> } | null = null;
  offline = false;
  html = false;
  cartAnswer: ((items: CartRequest[]) => unknown) | null = null;
  readonly carts: CartRequest[][] = [];
  broken = new Set<string>();
  taxRates: Record<string, number> = { AT: 0.2, IT: 0.22, GB: 0.2 };
  readonly requests: SeenRequest[] = [];
  readonly #clock: FakeClock;

  constructor(clock: FakeClock, products: FakeProduct[] = SAMPLE_PRODUCTS) {
    this.#clock = clock;
    this.products = structuredClone(products);
  }

  readonly fetch: typeof fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const headers = new Headers(init?.headers);
    if (this.offline) return Promise.reject(new TypeError("fetch failed"));
    const response = url.href === CART_API ? this.#cart(init?.body) : this.#answer(url, headers);
    this.requests.push({ at: this.#clock.now(), url, headers, status: response.status });
    return Promise.resolve(response);
  };

  variant(sku: string): FakeVariant {
    const found = this.products.flatMap((product) => product.variants).find((variant) => variant.sku === sku);
    if (!found) throw new Error(`No ${sku} in the fake store`);
    return found;
  }

  paths(): string[] {
    return this.requests.map(({ url }) => url.pathname.split("/en/")[1]?.replace(".json", "") ?? "home");
  }

  #answer(url: URL, headers: Headers): Response {
    if (this.refuse) return new Response("Too many requests", this.refuse);
    if (this.html) return new Response("<html>Checking your browser</html>", { status: 200 });
    if (!url.pathname.startsWith("/_next/data/")) return new Response(`<script>{"buildId":"${this.buildId}"}</script>`);
    if (!url.pathname.startsWith(`/_next/data/${this.buildId}/`)) return new Response("{}", { status: 404 });
    const path = url.pathname.split("/en/")[1]?.replace(".json", "") ?? "";
    const slug = path.split("/").at(-1) ?? "";
    const body = path.includes("products/") ? this.#product(slug, path) : this.#category(slug, headers);
    if (body === null) return new Response('{"notFound":true}', { status: 404 });
    const text = JSON.stringify(body);
    const etag = `"${createHash("sha1").update(text).digest("hex").slice(0, 12)}"`;
    const asksAgain = headers.get("if-none-match") === etag && headers.get("cache-control") !== "no-cache";
    return asksAgain ? new Response(null, { status: 304 }) : new Response(text, { headers: { etag } });
  }

  #cart(body: unknown): Response {
    if (this.refuse) return new Response("Forbidden", this.refuse);
    const { variables } = JSON.parse(String(body)) as { variables: { input: { items: CartRequest[] } } };
    const { items } = variables.input;
    this.carts.push(items);
    const listed = items.map(({ storeProductVariantId, quantity }) => ({ sku: storeProductVariantId.replace(/^id-/, ""), quantity }));
    const answer = this.cartAnswer?.(items) ?? { data: { storefrontCreateCheckout: { checkout: { id: `cart-${this.carts.length}`, items: listed } } } };
    return Response.json(answer);
  }

  #category(slug: string, headers: Headers): unknown {
    if (this.broken.has(`category/${slug}`)) return { pageProps: { layout: "new" } };
    const country = /pref_country=([A-Z]{2})/.exec(headers.get("cookie") ?? "")?.[1] ?? "AT";
    const code = country in this.taxRates ? country : "AT";
    const products = this.products.filter((product) => product.category === slug).map((product) => rawProduct(product));
    return { pageProps: { countryTaxRate: { countryCode: code, rate: this.taxRates[code] }, subCategories: [{ products }] } };
  }

  #product(slug: string, path: string): unknown {
    if (this.broken.has(`products/${slug}`)) return { pageProps: { layout: "new" } };
    const product = this.products.find((candidate) => candidate.slug === slug);
    const home = product?.movedTo;
    if (home !== undefined && home !== `/eu/en/${path}`) return { pageProps: { __N_REDIRECT: home, __N_REDIRECT_STATUS: 307 }, __N_SSP: true };
    return product ? { pageProps: { collection: { products: [rawProduct(product)] } } } : null;
  }
}

const filler: FakeProduct[] = CATEGORIES.map((category, index) => ({
  slug: `filler-${index}`,
  title: `Filler ${index}`,
  category,
  variants: [{ sku: `FILLER-${index}` }],
}));

export const SAMPLE_PRODUCTS: FakeProduct[] = [
  ...filler,
  { slug: "gate-one", title: "Gate One", category: "all-cloud-gateways", variants: [{ sku: "GATE-ONE-EU", price: 44_900, withSurcharges: 49_400 }] },
  {
    slug: "eye-turret",
    title: "Eye Turret",
    category: "all-physical-security",
    variants: [
      { sku: "EYE-T-B", color: "Black", price: 17_900 },
      { sku: "EYE-T-W", color: "White", price: 17_900, status: "SoldOut", restock: "2026-12-31", soldOutAt: "2026-12-17T15:14:53.057Z" },
    ],
  },
  { slug: "door-sensor", title: "Door Sensor", category: "all-physical-security", variants: [{ sku: "DOOR-S-EU", price: 3_500 }] },
  { slug: "patch-cable", title: "Patch Cable", category: "accessories-cables-dacs", variants: [{ sku: "PATCH-100%", price: 550, regular: 700, minProductQty: 3 }] },
];
