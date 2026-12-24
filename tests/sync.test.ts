import { beforeEach, describe, expect, it } from "vitest";
import { DAY, MINUTE } from "../src/clock.js";
import { MAX_GAP_MS, MIN_GAP_MS } from "../src/store/pacer.js";
import { CATEGORY_PATHS } from "../src/store/regions.js";
import { UNLISTED } from "../src/store/status.js";
import { createWorld, type World } from "./support/world.js";

const TRACKED = ["EYE-T-B", "EYE-T-W", "DOOR-S-EU", "GATE-ONE-EU"];

async function nextRound(world: World, tracked = TRACKED) {
  world.clock.time = Math.max(world.clock.now(), world.schedule.nextAt("eu", "timer"));
  world.store.requests.length = 0;
  return world.sync.round("eu", tracked, "timer");
}

describe("store rounds", () => {
  let world: World;

  beforeEach(async () => {
    world = createWorld();
    await world.sync.round("eu", TRACKED, "timer");
  });

  it("reads the whole catalogue first, one request at a time, two to four seconds apart", () => {
    expect(world.store.paths()).toEqual(["home", ...CATEGORY_PATHS]);
    const times = world.store.requests.map(({ at }) => at);
    for (const [index, time] of times.slice(1).entries()) {
      const gap = time - (times[index] ?? 0);
      expect(gap).toBeGreaterThanOrEqual(MIN_GAP_MS);
      expect(gap).toBeLessThanOrEqual(MAX_GAP_MS);
    }
    expect(world.store.requests.every(({ headers }) => headers.get("user-agent") === "Stocknock/test")).toBe(true);
  });

  it("then reads only the categories of the tracked items, and they cost nothing when unchanged", async () => {
    expect(await nextRound(world)).toEqual({ outcome: "read", fresh: 0, unchanged: 2 });
    expect(world.store.paths().sort()).toEqual(["category/all-cloud-gateways", "category/all-physical-security"]);
    expect(world.store.requests.map(({ status }) => status)).toEqual([304, 304]);
    expect(world.schedule.state("eu").lastReadAt).toBe(world.clock.now());
    expect(world.catalog.find("eu", "EYE-T-B")?.seenAt).toBeGreaterThan(world.clock.now() - MINUTE);
  });

  it("picks the fewest pages when an item is in more than one category", async () => {
    const [gate, turret] = [world.store.products.find(({ slug }) => slug === "gate-one"), world.store.products.find(({ slug }) => slug === "eye-turret")];
    if (!gate || !turret) throw new Error("missing sample products");
    world.store.products.push({ ...gate, category: "all-integrations" }, { ...turret, category: "all-integrations" });
    world.clock.advance(DAY);
    await nextRound(world);
    expect(world.catalog.pagesFor("eu", ["GATE-ONE-EU", "EYE-T-B"])).toEqual(["category/all-integrations"]);
    expect(world.catalog.pagesFor("eu", [])).toEqual([]);
  });

  it("refreshes the whole catalogue once a day", async () => {
    world.clock.advance(DAY);
    await nextRound(world);
    expect(world.store.paths()).toEqual([...CATEGORY_PATHS]);
    await nextRound(world);
    expect(world.store.requests).toHaveLength(2);
  });

  it("follows a new build of the store with one home read", async () => {
    world.store.buildId = "build-2";
    expect((await nextRound(world)).outcome).toBe("read");
    expect(world.store.paths().filter((path) => path === "home")).toHaveLength(1);
    expect(world.schedule.state("eu").buildId).toBe("build-2");
  });

  it("reads the home once when the new build does not answer either", async () => {
    world.store.buildId = "build-2";
    const answer = world.store.fetch;
    let homeReads = 0;
    const stuck: typeof fetch = async (input, init) => {
      const response = await answer(input, init);
      const isHome = !new Request(input).url.includes("/_next/data/");
      if (isHome) homeReads += 1;
      return isHome ? response : new Response("{}", { status: 404 });
    };
    Object.assign(world.store, { fetch: stuck });
    world.clock.time = world.schedule.nextAt("eu", "timer");
    expect(await world.restart().sync.round("eu", TRACKED, "timer")).toMatchObject({ outcome: "partial" });
    expect(homeReads).toBe(1);
    expect(world.catalog.find("eu", "EYE-T-B")?.status).toBe("Available");
  });

  it("records only the changes, with the sold out date the store gives", async () => {
    expect(world.catalog.history("eu", "EYE-T-W")).toEqual([{ at: Date.parse("2026-12-17T15:14:53.057Z"), status: "SoldOut" }]);
    await nextRound(world);
    expect(world.catalog.history("eu", "EYE-T-W")).toHaveLength(1);
    Object.assign(world.store.variant("EYE-T-W"), { status: "Available", restock: undefined, soldOutAt: undefined });
    await nextRound(world);
    Object.assign(world.store.variant("EYE-T-W"), { status: "SoldOut", soldOutAt: "2020-01-01T00:00:00Z" });
    await nextRound(world);
    const history = world.catalog.history("eu", "EYE-T-W");
    expect(history.map(({ status }) => status)).toEqual(["SoldOut", "Available", "SoldOut"]);
    expect(history[2]?.at).toBeGreaterThan(history[1]?.at ?? 0);
  });

  it("never turns an unreadable page into sold out", async () => {
    world.store.broken.add("category/all-physical-security");
    const report = await nextRound(world);
    expect(report).toMatchObject({ outcome: "partial", unread: ["category/all-physical-security"] });
    expect(world.catalog.find("eu", "EYE-T-B")?.status).toBe("Available");
    expect(world.schedule.state("eu").lastError).toContain("Unexpected page format at pageProps.subCategories");
    world.store.broken.clear();
    expect((await nextRound(world)).outcome).toBe("read");
    expect(world.schedule.state("eu").lastError).toBeNull();
  });

  it("treats an empty category as unread", async () => {
    world.store.products = world.store.products.filter(({ category }) => category !== "all-physical-security");
    expect(await nextRound(world)).toMatchObject({ outcome: "partial", unread: ["category/all-physical-security"] });
    expect(world.catalog.find("eu", "DOOR-S-EU")?.status).toBe("Available");
  });

  it("stops at the first refusal without asking for the other pages", async () => {
    for (const answer of [{ status: 429 }, { status: 403 }, { status: 503 }, { status: 302 }]) {
      const fresh = createWorld();
      fresh.store.refuse = answer;
      expect((await fresh.sync.round("eu", TRACKED, "timer")).outcome).toBe("refused");
      expect(fresh.store.requests).toHaveLength(1);
    }
  });

  it("reads a challenge page as a refusal", async () => {
    world.store.html = true;
    expect(await nextRound(world)).toMatchObject({ outcome: "refused", message: "The store answered with something that is not JSON" });
    expect(world.store.requests).toHaveLength(1);
  });

  it("stops at a challenge in place of the home page, before the first build and after a new one", async () => {
    const first = createWorld();
    first.store.html = true;
    expect((await first.sync.round("eu", TRACKED, "timer")).outcome).toBe("refused");
    expect(first.store.paths()).toEqual(["home"]);
    expect(first.schedule.state("eu").refusals).toBe(1);
    world.store.buildId = "build-2";
    const answer = world.store.fetch;
    const challenged: typeof fetch = async (input, init) => {
      const response = await answer(input, init);
      return new Request(input).url.includes("/_next/data/") ? response : new Response("<html>Checking your browser</html>");
    };
    Object.assign(world.store, { fetch: challenged });
    expect((await nextRound(world.restart())).outcome).toBe("refused");
    expect(world.store.paths()).toEqual(["category/all-physical-security", "home"]);
  });

  it("does not take a status it does not know for sold out", async () => {
    Object.assign(world.store.variant("DOOR-S-EU"), { status: "InStock" });
    expect(await nextRound(world)).toMatchObject({ outcome: "partial", unread: ["category/all-physical-security"] });
    expect(world.catalog.find("eu", "DOOR-S-EU")?.status).toBe("Available");
  });

  it("asks again only for the category it could not read, not for the whole catalogue", async () => {
    world.store.broken.add("category/all-integrations");
    world.clock.advance(DAY);
    expect((await nextRound(world)).outcome).toBe("partial");
    expect(world.store.paths()).toEqual([...CATEGORY_PATHS]);
    await nextRound(world);
    expect(world.store.paths()).toEqual(["category/all-integrations", "category/all-physical-security", "category/all-cloud-gateways"]);
    world.store.broken.clear();
    expect((await nextRound(world)).outcome).toBe("read");
    await nextRound(world);
    expect(world.store.requests).toHaveLength(2);
  });

  it("reads the whole catalogue again at the next round when the first time nothing could be read", async () => {
    const fresh = createWorld();
    for (const path of CATEGORY_PATHS) fresh.store.broken.add(path);
    await nextRound(fresh);
    expect(fresh.schedule.state("eu").catalogReadAt).toBeNull();
    fresh.store.broken.clear();
    await nextRound(fresh);
    expect(fresh.store.paths()).toEqual([...CATEGORY_PATHS]);
  });

  it("does not call a round that asked for nothing a read", async () => {
    const readAt = world.schedule.state("eu").lastReadAt;
    expect(await nextRound(world, ["NOT-THERE"])).toEqual({ outcome: "read", fresh: 0, unchanged: 0 });
    expect(world.store.requests).toEqual([]);
    expect(world.schedule.state("eu").lastReadAt).toBe(readAt);
  });

  it("keeps its turn while there is nothing to read, and still reads a catalogue a day old", async () => {
    const before = world.schedule.state("eu");
    expect(await nextRound(world, [])).toEqual({ outcome: "idle" });
    expect(world.schedule.state("eu")).toEqual(before);
    expect((await world.sync.round("eu", TRACKED, "timer")).outcome).toBe("read");
    world.clock.time += DAY;
    expect((await nextRound(world, [])).outcome).toBe("read");
    expect(world.store.paths()).toEqual([...CATEGORY_PATHS]);
  });

  it("keeps the normal pace when the network is down", async () => {
    world.store.offline = true;
    expect((await nextRound(world)).outcome).toBe("unreachable");
    expect(world.schedule.state("eu")).toMatchObject({ refusals: 0, lastError: "The store cannot be reached: fetch failed" });
    expect(world.catalog.find("eu", "EYE-T-B")?.status).toBe("Available");
  });

  it("looks for a tracked item that left its category on the product page", async () => {
    const sensor = world.store.products.find(({ slug }) => slug === "door-sensor");
    if (!sensor) throw new Error("missing sample product");
    sensor.category = null;
    expect((await nextRound(world)).outcome).toBe("read");
    expect(world.store.paths()).toContain("products/door-sensor");
    expect(world.catalog.find("eu", "DOOR-S-EU")?.status).toBe("Available");
    await nextRound(world);
    expect(world.store.requests.map(({ status }) => status)).toEqual([304, 304, 304]);
  });

  it("follows a product page that the store keeps at a longer address, and then asks there directly", async () => {
    const home = "category/sensors/collections/doors/products/door-sensor";
    const sensor = world.store.products.find(({ slug }) => slug === "door-sensor");
    if (!sensor) throw new Error("missing sample product");
    Object.assign(sensor, { category: null, movedTo: `/eu/en/${home}` });
    expect((await nextRound(world)).outcome).toBe("read");
    expect(world.store.paths().slice(-2)).toEqual(["products/door-sensor", home]);
    expect(world.catalog.find("eu", "DOOR-S-EU")?.status).toBe("Available");
    await nextRound(world);
    expect(world.store.paths()).toContain(home);
    expect(world.store.paths()).not.toContain("products/door-sensor");
    sensor.movedTo = "/eu/en/category/alarms/products/door-sensor";
    await nextRound(world);
    expect(world.catalog.pagesFor("eu", ["DOOR-S-EU"])).toEqual(["category/alarms/products/door-sensor"]);
  });

  it("takes a redirect to anything else for a removed product", async () => {
    for (const movedTo of ["/eu/en", "/uk/en/products/door-sensor", "/eu/en/products/eye-turret", "https://example.test/products/door-sensor"]) {
      const fresh = createWorld();
      await fresh.sync.round("eu", TRACKED, "timer");
      Object.assign(fresh.store.products.find(({ slug }) => slug === "door-sensor") ?? {}, { category: null, movedTo });
      await nextRound(fresh);
      expect(fresh.catalog.find("eu", "DOOR-S-EU")?.status).toBe(UNLISTED);
    }
  });

  it("does not take a category that moved for removed products", async () => {
    const answer = world.store.fetch;
    const moved: typeof fetch = async (input, init) => {
      const response = await answer(input, init);
      const isCategory = new Request(input).url.includes("/category/all-physical-security.json");
      return isCategory ? new Response('{"pageProps":{"__N_REDIRECT":"/eu/en"}}') : response;
    };
    Object.assign(world.store, { fetch: moved });
    expect(await nextRound(world.restart())).toMatchObject({ outcome: "partial", unread: ["category/all-physical-security"] });
    expect(world.catalog.find("eu", "DOOR-S-EU")?.status).toBe("Available");
  });

  it("marks a product the store removed as unlisted, and asks again only once a day", async () => {
    world.store.products = world.store.products.filter(({ slug }) => slug !== "door-sensor");
    await nextRound(world);
    expect(world.catalog.find("eu", "DOOR-S-EU")).toMatchObject({ status: UNLISTED, restockOn: null });
    expect(world.catalog.history("eu", "DOOR-S-EU").map(({ status }) => status)).toEqual(["Available", UNLISTED]);
    expect(world.store.paths()).not.toContain("home");
    await nextRound(world);
    expect(world.store.paths()).not.toContain("products/door-sensor");
    world.clock.advance(DAY);
    await nextRound(world);
    expect(world.store.paths()).toContain("products/door-sensor");
  });

  it("asks once when a product page disappears too", async () => {
    const sensor = world.store.products.find(({ slug }) => slug === "door-sensor");
    if (!sensor) throw new Error("missing sample product");
    sensor.category = null;
    await nextRound(world);
    world.store.products = world.store.products.filter(({ slug }) => slug !== "door-sensor");
    await nextRound(world);
    expect(world.store.paths().filter((path) => path === "products/door-sensor")).toHaveLength(1);
    expect(world.catalog.find("eu", "DOOR-S-EU")?.status).toBe(UNLISTED);
  });

  it("does not call an item removed when its product page cannot be read", async () => {
    const sensor = world.store.products.find(({ slug }) => slug === "door-sensor");
    if (!sensor) throw new Error("missing sample product");
    sensor.category = null;
    world.store.broken.add("products/door-sensor");
    expect(await nextRound(world)).toMatchObject({ outcome: "partial", unread: ["products/door-sensor"] });
    expect(world.catalog.find("eu", "DOOR-S-EU")?.status).toBe("Available");
  });

  it("marks untracked items as unlisted only after a full read", async () => {
    world.store.products = world.store.products.filter(({ slug }) => slug !== "patch-cable");
    await nextRound(world);
    expect(world.catalog.find("eu", "PATCH-100%")?.status).toBe("Available");
    world.clock.advance(DAY);
    await nextRound(world);
    expect(world.catalog.find("eu", "PATCH-100%")?.status).toBe(UNLISTED);
  });

  it("lets a programming error through instead of hiding it", async () => {
    world.db.exec("DROP TABLE listings");
    world.clock.advance(DAY);
    await expect(world.sync.round("eu", TRACKED, "timer")).rejects.toThrow("no such table");
  });
});
