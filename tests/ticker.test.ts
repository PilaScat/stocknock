import { describe, expect, it } from "vitest";
import { createTicker } from "../src/ticker.js";
import { createWorld } from "./support/world.js";

describe("ticker", () => {
  it("does not start while the previous run is still going", async () => {
    const tick = createTicker(createWorld());
    const first = tick();
    expect(tick()).toBe(first);
    await first;
    const next = tick();
    expect(next).not.toBe(first);
    await next;
  });

  it("survives a database that does not answer, and says so in the log", async () => {
    const world = createWorld();
    world.db.exec("DROP TABLE order_destinations; DROP TABLE item_choices; DROP TABLE order_items; DROP TABLE orders");
    await createTicker(world)();
    expect(world.lines.some((line) => line.includes("tick failed") && line.includes("no such table"))).toBe(true);
  });
});
