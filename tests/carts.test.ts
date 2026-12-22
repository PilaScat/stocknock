import { beforeEach, describe, expect, it } from "vitest";
import { HOUR, MINUTE } from "../src/clock.js";
import type { Order } from "../src/orders/model.js";
import { shareMessage } from "../src/orders/share.js";
import { createWorld, type World } from "./support/world.js";

const one = (sku: string, multiplier = 1) => ({ choices: [{ sku, multiplier }] });

let world: World;

beforeEach(async () => {
  world = createWorld();
  await world.sync.round("eu", [], "timer");
});

const linkFor = (order: Order) => world.carts.linkFor(order, world.orders.summary(order));
const leftOf = async (order: Order) => (await linkFor(order))?.left.map(({ pick }) => pick.sku);

describe("cart link", () => {
  it("fills a cart with what is in stock and says what is left out", async () => {
    const order = world.order([{ ...one("DOOR-S-EU"), quantity: 2 }, one("EYE-T-W"), one("DOOR-S-EU", 3), { ...one("GATE-ONE-EU"), optional: true }, one("NOT-THERE")]);
    const cart = await linkFor(order);
    expect(world.store.carts).toEqual([
      [
        { storeProductVariantId: "id-DOOR-S-EU", quantity: 5 },
        { storeProductVariantId: "id-GATE-ONE-EU", quantity: 1 },
      ],
    ]);
    expect(cart?.url).toBe("https://eu.store.ui.com/eu/en/checkout/cart-1");
    const text = shareMessage(order, world.orders.summary(order), { prices: "none", cart, locale: "it", now: world.clock.now() });
    expect(text).toContain(`Office, store UniFi Europa

Carrello già pronto:
https://eu.store.ui.com/eu/en/checkout/cart-1
Non sono nel carrello: Eye Turret, White; NOT-THERE

2 × Door Sensor
`);
  });

  it("asks for a new cart only when the contents change or after an hour", async () => {
    const { id } = world.order([one("DOOR-S-EU")]);
    await Promise.all([linkFor(world.orders.get(id)), linkFor(world.orders.get(id))]);
    world.orders.update(id, { name: "Shop" });
    await linkFor(world.orders.get(id));
    expect(world.store.carts).toHaveLength(1);
    world.orders.addItems(id, [one("EYE-T-B")]);
    await linkFor(world.orders.get(id));
    expect(world.store.carts).toHaveLength(2);
    world.clock.advance(HOUR);
    await linkFor(world.orders.get(id));
    expect(world.store.carts).toHaveLength(3);
  });

  it("does not ask when there is nothing to put in, or the order is bought", async () => {
    expect(await linkFor(world.order([one("EYE-T-W")]))).toBeNull();
    expect(await linkFor(world.orders.purchase(world.order([one("DOOR-S-EU")]).id))).toBeNull();
    expect(world.store.carts).toEqual([]);
  });

  it("notices the pieces the store did not put in", async () => {
    world.store.cartAnswer = () => ({ data: { storefrontCreateCheckout: { checkout: { id: "short", items: [{ sku: "DOOR-S-EU", quantity: 1 }] } } } });
    expect(await leftOf(world.order([{ ...one("DOOR-S-EU"), quantity: 4 }, one("EYE-T-B")]))).toEqual(["DOOR-S-EU", "EYE-T-B"]);
  });

  it("leaves the message without a link when the store changes, and waits before asking again", async () => {
    const order = world.order([one("DOOR-S-EU")]);
    world.store.cartAnswer = () => ({ errors: [{ message: "Unknown type" }], data: null });
    expect(await linkFor(order)).toBeNull();
    expect(await linkFor(order)).toBeNull();
    expect(world.store.carts).toHaveLength(1);
    expect(world.lines.some((line) => line.includes("cart not created"))).toBe(true);
    world.store.cartAnswer = null;
    world.clock.advance(5 * MINUTE);
    expect((await linkFor(order))?.url).toContain("cart-2");
  });

  it("does not slow down the rounds when only the cart is refused, and stays away while the store refuses", async () => {
    const order = world.order([one("DOOR-S-EU")]);
    world.store.refuse = { status: 403 };
    expect(await linkFor(order)).toBeNull();
    expect(world.schedule.state("eu").refusals).toBe(0);
    await world.next();
    const asked = world.store.requests.length;
    world.clock.advance(6 * MINUTE);
    expect(await linkFor(order)).toBeNull();
    expect(world.store.requests).toHaveLength(asked);
  });

  it("cannot put in a variant whose id the store does not give", async () => {
    world.db.exec("UPDATE catalog SET variant_id = NULL WHERE sku = 'EYE-T-B'");
    expect(await leftOf(world.order([one("DOOR-S-EU"), one("EYE-T-B")]))).toEqual(["EYE-T-B"]);
  });
});
