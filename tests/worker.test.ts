import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { beforeEach, describe, expect, it, vi } from "vitest";

const code = readFileSync(fileURLToPath(new URL("../src/web/public/sw.js", import.meta.url)), "utf8");
const origin = "https://stocknock.example.test";

type Listener = (event: Record<string, unknown>) => void;

const listeners = new Map<string, Listener>();
const showNotification = vi.fn(() => Promise.resolve());
const openWindow = vi.fn(() => Promise.resolve());
const focus = vi.fn(() => Promise.resolve());
let windows: { url: string; focus: typeof focus }[];

async function happens(name: string, event: Record<string, unknown>): Promise<void> {
  let work: unknown;
  listeners.get(name)?.({ ...event, waitUntil: (promise: unknown) => (work = promise) });
  await work;
}

beforeEach(() => {
  vi.clearAllMocks();
  windows = [];
  const self = {
    addEventListener: (name: string, listener: Listener) => listeners.set(name, listener),
    location: { origin },
    registration: { showNotification },
    clients: { matchAll: () => Promise.resolve(windows), openWindow },
  };
  runInNewContext(code, { self, URL });
});

describe("service worker", () => {
  it("shows the alert it receives, with a blank icon next to the one of the system", async () => {
    await happens("push", { data: { json: () => ({ title: "Office: ready", body: "Total €10.00", path: "/orders/3" }) } });
    expect(showNotification).toHaveBeenCalledWith("Office: ready", { body: "Total €10.00", icon: "/assets/blank-192.png", badge: "/assets/badge-96.png", data: { path: "/orders/3" } });
  });

  it("opens the order when the alert is pressed, or goes back to its page", async () => {
    const close = vi.fn();
    const notification = { close, data: { path: "/orders/3" } };
    windows = [{ url: `${origin}/settings`, focus }];
    await happens("notificationclick", { notification });
    expect(openWindow).toHaveBeenCalledWith(`${origin}/orders/3`);
    windows = [{ url: `${origin}/orders/3`, focus }];
    await happens("notificationclick", { notification });
    expect(focus).toHaveBeenCalledOnce();
    expect(openWindow).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledTimes(2);
  });
});
