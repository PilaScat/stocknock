import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { StoreClient, conditionalHeaders } from "../src/store/client.js";
import { Pacer } from "../src/store/pacer.js";
import { REGIONS, dataUrl, isStoreId, productUrl, type StoreId } from "../src/store/regions.js";
import { FakeClock } from "./support/fake-clock.js";

function clientWith(answer: () => Response | Promise<Response>): StoreClient {
  return new StoreClient({ pacer: new Pacer(new FakeClock()), userAgent: "Stocknock/test", fetch: () => Promise.resolve(answer()) });
}

describe("store client", () => {
  it("gets a 304 through the real fetch, which would otherwise ask with no-cache", async () => {
    const seen: (string | undefined)[] = [];
    const server = createServer((request, response) => {
      seen.push(request.headers["cache-control"]);
      response.writeHead(request.headers["cache-control"] === "no-cache" ? 200 : 304).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const local = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    try {
      const client = new StoreClient({ pacer: new Pacer(new FakeClock()), userAgent: "Stocknock/test", fetch: (_url, init) => fetch(local, init) });
      expect(await client.readPage("eu", "build", "category/all-wifi", { etag: '"abc"' })).toEqual({ kind: "unchanged" });
      await fetch(local, { headers: { "if-none-match": '"abc"' } });
      expect(seen).toEqual(["max-age=0", "no-cache"]);
    } finally {
      server.close();
    }
  });

  it("sends no conditional header without an etag", () => {
    expect(conditionalHeaders(null)).toEqual({});
    expect(conditionalHeaders(undefined)).toEqual({});
  });

  it("refuses to leave the store hosts", async () => {
    const region = REGIONS.eu as { origin: string };
    const original = region.origin;
    region.origin = "https://example.test";
    try {
      await expect(clientWith(() => new Response("{}")).readPage("eu", "build", "category/all-wifi")).rejects.toMatchObject({ kind: "host" });
    } finally {
      region.origin = original;
    }
  });

  it("reports a home page without a build id", async () => {
    await expect(clientWith(() => new Response("<html></html>")).readBuildId("eu")).rejects.toMatchObject({ kind: "refused" });
    await expect(clientWith(() => new Response(null)).readBuildId("eu")).rejects.toMatchObject({ kind: "refused" });
  });

  it("stops reading an answer that is too large", async () => {
    const chunk = new Uint8Array(5 * 1024 * 1024).fill(32);
    const endless = () => new Response(new ReadableStream({ pull: (controller) => controller.enqueue(chunk) }));
    await expect(clientWith(endless).readPage("eu", "build", "category/all-wifi")).rejects.toMatchObject({ kind: "shape" });
  });

  it("reports a connection lost halfway as a network problem", async () => {
    const cut = () => new Response(new ReadableStream({ pull: (controller) => controller.error("reset") }));
    await expect(clientWith(cut).readPage("eu", "build", "category/all-wifi")).rejects.toMatchObject({
      kind: "network",
      message: "The store cannot be reached: unknown network error",
    });
  });
});

describe("regions", () => {
  it("builds the addresses of data and product pages", () => {
    expect(dataUrl("uk", "b1", "category/all-wifi")).toBe("https://uk.store.ui.com/_next/data/b1/uk/en/category/all-wifi.json?store=uk&language=en&category=all-wifi");
    expect(dataUrl("us", "b1", "products/a-b")).toBe("https://store.ui.com/_next/data/b1/us/en/products/a-b.json?store=us&language=en&product=a-b");
    expect(dataUrl("eu", "b1", "category/a/collections/b/products/c")).toBe(
      "https://eu.store.ui.com/_next/data/b1/eu/en/category/a/collections/b/products/c.json?store=eu&language=en&category=a&collection=b&product=c",
    );
    expect(productUrl({ store: "eu", productSlug: "door-sensor", variantSlug: "door-s-eu" })).toBe("https://eu.store.ui.com/eu/en/products/door-sensor?variant=door-s-eu");
  });

  it("knows its stores", () => {
    expect((["eu", "us", "uk", "ca"] satisfies StoreId[]).every(isStoreId)).toBe(true);
    expect(isStoreId("jp")).toBe(false);
  });
});
