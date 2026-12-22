import { describe, expect, it } from "vitest";
import { DAY } from "../src/clock.js";
import { openDatabase } from "../src/db/database.js";
import { spansOf } from "../src/orders/timeline.js";
import { Settings } from "../src/settings.js";
import { Updates } from "../src/updates.js";
import { FakeClock } from "./support/fake-clock.js";

function setup(version: string, answer: () => Response | Promise<Response>) {
  const clock = new FakeClock();
  const requests: { url: string; agent: string | null }[] = [];
  const fetchRelease: typeof fetch = async (input, init) => {
    requests.push({ url: String(input instanceof Request ? input.url : input), agent: new Headers(init?.headers).get("user-agent") });
    return answer();
  };
  const updates = new Updates({ settings: new Settings(openDatabase(":memory:")), clock, version, fetch: fetchRelease });
  return { updates, clock, requests };
}

describe("new version", () => {
  it("is asked for once a day and shown only when it is newer", async () => {
    let tag = "v2027.1.10";
    const { updates, clock, requests } = setup("2027.1.9", () => Response.json({ tag_name: tag }));
    expect(updates.newer()).toBeNull();
    await updates.refresh();
    await updates.refresh();
    expect(updates.newer()).toBe("2027.1.10");
    expect(requests).toEqual([{ url: "https://api.github.com/repos/PilaScat/stocknock/releases/latest", agent: "Stocknock/2027.1.9" }]);
    clock.advance(DAY);
    tag = "v2026.12.30";
    await updates.refresh();
    expect(requests).toHaveLength(2);
    expect(updates.newer()).toBeNull();
    tag = "v2027.1.9";
    clock.advance(DAY);
    await updates.refresh();
    expect(updates.newer()).toBeNull();
  });

  it("stays quiet when GitHub does not answer, answers badly, or the version is a local build", async () => {
    const answers = [() => Promise.reject(new TypeError("offline")), () => new Response("", { status: 403 }), () => Response.json({ tag_name: "nightly" })];
    for (const answer of answers) {
      const { updates } = setup("2027.1.9", answer);
      await updates.refresh();
      expect(updates.newer()).toBeNull();
    }
    const local = setup("dev", () => Response.json({ tag_name: "v2027.1.10" }));
    await local.updates.refresh();
    expect(local.requests).toEqual([]);
  });
});

describe("availability spans", () => {
  const history = (...points: [number, string][]) => points.map(([at, status]) => ({ at, status }));

  it("cut the history at the window and join equal states", () => {
    const seen = history([0, "SoldOut"], [40, "Available"], [60, "Backorder"], [80, "ComingSoon"], [90, "SoldOut"], [300, "Available"]);
    expect(spansOf([seen], 20, 100)).toEqual([
      { from: 20, to: 40, state: "missing" },
      { from: 40, to: 80, state: "available" },
      { from: 80, to: 100, state: "missing" },
    ]);
  });

  it("are available while one accepted variant is, and unknown before the first read", () => {
    const [first, second] = [history([30, "Available"], [50, "SoldOut"]), history([40, "SoldOut"], [70, "Available"])];
    expect(spansOf([first, second], 0, 100).map(({ from, state }) => [from, state])).toEqual([
      [0, "unknown"],
      [30, "available"],
      [50, "missing"],
      [70, "available"],
    ]);
    expect(spansOf([[]], 0, 100)).toEqual([{ from: 0, to: 100, state: "unknown" }]);
  });
});
