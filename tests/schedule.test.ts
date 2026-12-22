import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { DAY, HOUR, MINUTE } from "../src/clock.js";
import { openDatabase } from "../src/db/database.js";
import { MAX_BACKOFF_MS, MIN_INTERVAL_MS, RoundSchedule, safeInterval } from "../src/store/schedule.js";
import { FakeClock } from "./support/fake-clock.js";
import { createWorld, type World } from "./support/world.js";

const TRACKED = ["GATE-ONE-EU", "EYE-T-B"];

function roundStarts(world: World): number[] {
  return world.store.requests.filter(({ url }) => url.pathname.endsWith("/category/all-cloud-gateways.json")).map(({ at }) => at);
}

function gaps(times: number[]): number[] {
  return times.slice(1).map((time, index) => time - (times[index] ?? 0));
}

describe("round schedule", () => {
  it("never goes below five minutes, whatever the setting", () => {
    expect(safeInterval(1)).toBe(MIN_INTERVAL_MS);
    expect(safeInterval(-10)).toBe(MIN_INTERVAL_MS);
    expect(safeInterval(Number.NaN)).toBe(15 * MINUTE);
    expect(safeInterval(HOUR)).toBe(HOUR);
  });

  it("holds the floor for 24 hours of timer, manual checks and restarts", async () => {
    let world = createWorld({ intervalMinutes: 5 });
    const end = world.clock.now() + DAY;
    let step = 0;
    while (world.clock.now() < end) {
      step += 1;
      if (step % 7 === 0) world = world.restart();
      world.clock.randomValue = (step % 10) / 10;
      await world.sync.round("eu", TRACKED, step % 2 === 0 ? "manual" : "timer");
      world.clock.advance(20_000);
    }
    const starts = roundStarts(world);
    expect(starts.length).toBeGreaterThan(200);
    expect(Math.min(...gaps(starts))).toBeGreaterThanOrEqual(MIN_INTERVAL_MS - 4_000);
    expect(starts.length).toBeLessThanOrEqual(DAY / MIN_INTERVAL_MS + 1);
  });

  it("claims at least five minutes apart for any order of attempts", async () => {
    await fc.assert(
      fc.property(fc.array(fc.tuple(fc.integer({ min: 0, max: 400_000 }), fc.boolean()), { maxLength: 80 }), (attempts) => {
        const clock = new FakeClock();
        const schedule = new RoundSchedule(openDatabase(":memory:"), clock, () => 1);
        const granted: number[] = [];
        for (const [wait, manual] of attempts) {
          clock.advance(wait);
          if (schedule.claim("eu", manual ? "manual" : "timer").granted) granted.push(clock.now());
        }
        return gaps(granted).every((gap) => gap >= MIN_INTERVAL_MS);
      }),
      { numRuns: 60 },
    );
  });

  it("spreads the timer around the interval and lets a manual check in earlier", () => {
    const world = createWorld();
    world.clock.randomValue = 0;
    expect(world.schedule.claim("eu", "timer")).toEqual({ granted: true });
    const start = world.clock.now();
    expect(world.schedule.nextAt("eu", "timer")).toBe(start + 13.5 * MINUTE);
    expect(world.schedule.nextAt("eu", "manual")).toBe(start + MIN_INTERVAL_MS);
    world.clock.advance(MIN_INTERVAL_MS);
    expect(world.schedule.claim("eu", "timer").granted).toBe(false);
    expect(world.schedule.claim("eu", "manual").granted).toBe(true);
  });

  it("doubles the wait at every refusal up to six hours, also for manual checks and after a restart", async () => {
    let world = createWorld();
    world.store.refuse = { status: 429 };
    const waits: number[] = [];
    for (let attempt = 0; attempt < 7; attempt += 1) {
      const report = await world.sync.round("eu", TRACKED, "manual");
      expect(report.outcome).toBe("refused");
      world = world.restart();
      const refused = await world.sync.round("eu", TRACKED, "manual");
      if (refused.outcome !== "waiting") throw new Error("the restart skipped the wait");
      waits.push(Math.round((refused.at - world.clock.now()) / MINUTE));
      world.clock.time = refused.at;
    }
    expect(waits).toEqual([30, 60, 120, 240, 360, 360, 360]);
    expect(world.store.requests).toHaveLength(7);
    expect(MAX_BACKOFF_MS).toBe(6 * HOUR);
  });

  it("obeys a longer Retry-After, in seconds or as a date, up to a day", async () => {
    for (const [header, minutes] of [["7200", 120], ["10", 30], [new Date(Date.now() + 3 * HOUR).toUTCString(), 180], ["9999999", 1440], ["soon", 30]] as const) {
      const world = createWorld();
      world.store.refuse = { status: 503, headers: { "retry-after": header } };
      await world.sync.round("eu", TRACKED, "timer");
      const wait = (world.schedule.nextAt("eu", "timer") - world.clock.now()) / MINUTE;
      expect(Math.abs(wait - minutes)).toBeLessThan(1);
      expect(world.schedule.isRefusing("eu")).toBe(true);
    }
  });

  it("never waits less than the interval after a refusal", async () => {
    const world = createWorld({ intervalMinutes: 720 });
    world.store.refuse = { status: 429 };
    await world.sync.round("eu", TRACKED, "timer");
    expect(world.schedule.nextAt("eu", "timer") - world.clock.now()).toBe(12 * HOUR);
  });

  it("forgets the refusals after a good round", async () => {
    const world = createWorld();
    world.store.refuse = { status: 403 };
    await world.sync.round("eu", TRACKED, "timer");
    world.store.refuse = null;
    world.clock.time = world.schedule.nextAt("eu", "timer");
    expect((await world.sync.round("eu", TRACKED, "timer")).outcome).toBe("read");
    expect(world.schedule.state("eu")).toMatchObject({ refusals: 0, lastError: null });
  });

  it("does not freeze when the system clock goes back", () => {
    const world = createWorld();
    world.schedule.claim("eu", "timer");
    world.clock.advance(-30 * DAY);
    const at = world.schedule.nextAt("eu", "manual");
    expect(at - world.clock.now()).toBe(MIN_INTERVAL_MS);
    world.clock.time = at;
    expect(world.schedule.claim("eu", "manual").granted).toBe(true);
  });

  it("keeps the stores independent", () => {
    const world = createWorld();
    expect(world.schedule.claim("eu", "timer").granted).toBe(true);
    expect(world.schedule.claim("uk", "timer").granted).toBe(true);
  });
});
