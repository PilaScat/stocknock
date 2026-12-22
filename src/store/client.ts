import { StoreError } from "../errors.js";
import type { Pacer } from "./pacer.js";
import { parseCart, redirectIn, type Cart } from "./pages.js";
import { CART_API, REGIONS, dataUrl, homeUrl, type PagePath, type StoreId } from "./regions.js";

const ALLOWED_HOSTS = new Set([...Object.values(REGIONS).map(({ origin }) => origin), CART_API].map((address) => new URL(address).hostname));
const TIMEOUT_MS = 30_000;
const MAX_BODY_BYTES = 12 * 1024 * 1024;
const REFUSALS = new Set([401, 403, 429]);
const CREATE_CART =
  "mutation CreateCheckout($input: StorefrontCreateCheckoutInput!) { storefrontCreateCheckout(input: $input) { checkout { id items { sku quantity } } } }";
const BUILD_ID = /"buildId":"([A-Za-z0-9_-]+)"/;

export type PageAnswer = { kind: "unchanged" } | { kind: "moved"; to: string } | { kind: "fresh"; body: unknown; etag: string | null };

export interface PageOptions {
  etag?: string | null;
  country?: string;
}

export interface CartItem {
  variantId: string;
  quantity: number;
}

export interface StoreClientOptions {
  pacer: Pacer;
  userAgent: string;
  fetch?: typeof fetch;
}

export function conditionalHeaders(etag: string | null | undefined): Record<string, string> {
  return etag ? { "if-none-match": etag, "cache-control": "max-age=0" } : {};
}

function retryAfterMs(response: Response): number | null {
  const header = response.headers.get("retry-after");
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

async function limitedText(response: Response): Promise<string> {
  if (response.body === null) return "";
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new StoreError("shape", `Response larger than ${MAX_BODY_BYTES} bytes`);
    }
    chunks.push(value);
  }
}

export class StoreClient {
  readonly #options: StoreClientOptions;

  constructor(options: StoreClientOptions) {
    this.#options = options;
  }

  async readBuildId(store: StoreId): Promise<string> {
    const { text } = await this.#request(store, homeUrl(store), { accept: "text/html" });
    const buildId = BUILD_ID.exec(text)?.[1];
    if (!buildId) throw new StoreError("refused", "The store home page has no build id");
    return buildId;
  }

  async readPage(store: StoreId, buildId: string, path: PagePath, options: PageOptions = {}): Promise<PageAnswer> {
    const headers = {
      accept: "application/json",
      ...conditionalHeaders(options.etag),
      ...(options.country ? { cookie: `${store}_pref_country=${options.country}` } : {}),
    };
    const { response, text } = await this.#request(store, dataUrl(store, buildId, path), headers);
    if (response.status === 304) return { kind: "unchanged" };
    const body = parsedJson(text);
    const to = redirectIn(body);
    return to === null ? { kind: "fresh", body, etag: response.headers.get("etag") } : { kind: "moved", to };
  }

  async createCart(store: StoreId, items: readonly CartItem[]): Promise<Cart> {
    const input = { storeId: store, language: "en", items: items.map(({ variantId, quantity }) => ({ storeProductVariantId: variantId, quantity })) };
    const body = JSON.stringify({ operationName: "CreateCheckout", query: CREATE_CART, variables: { input } });
    const { text } = await this.#request(store, CART_API, { accept: "application/json", "content-type": "application/json" }, body);
    return parseCart(parsedJson(text));
  }

  #request(store: StoreId, url: string, headers: Record<string, string>, body?: string): Promise<{ response: Response; text: string }> {
    const { hostname, protocol } = new URL(url);
    if (protocol !== "https:" || !ALLOWED_HOSTS.has(hostname)) {
      return Promise.reject(new StoreError("host", `Host not allowed: ${hostname}`));
    }
    return this.#options.pacer.run(store, async () => {
      const response = await this.#fetch(url, headers, body);
      if (response.status === 304) return { response, text: "" };
      if (response.status === 404) throw notFoundError(await this.#text(response));
      if (REFUSALS.has(response.status) || response.status >= 500) {
        throw new StoreError("refused", `Status ${response.status}`, retryAfterMs(response));
      }
      if (response.status !== 200) throw new StoreError("refused", `Unexpected status ${response.status}`);
      return { response, text: await this.#text(response) };
    });
  }

  async #fetch(url: string, headers: Record<string, string>, body?: string): Promise<Response> {
    const doFetch = this.#options.fetch ?? fetch;
    try {
      return await doFetch(url, {
        ...(body === undefined ? {} : { method: "POST", body }),
        headers: { "user-agent": this.#options.userAgent, ...headers },
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (cause) {
      throw networkError(cause);
    }
  }

  async #text(response: Response): Promise<string> {
    try {
      return await limitedText(response);
    } catch (cause) {
      throw cause instanceof StoreError ? cause : networkError(cause);
    }
  }
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new StoreError("refused", "The store answered with something that is not JSON");
  }
}

function notFoundError(body: string): StoreError {
  return body.includes('"notFound":true')
    ? new StoreError("missing", "The store has no such page")
    : new StoreError("stale", "The store published a new version of its pages");
}

function networkError(cause: unknown): StoreError {
  const message = cause instanceof Error ? cause.message : "unknown network error";
  return new StoreError("network", `The store cannot be reached: ${message}`);
}
