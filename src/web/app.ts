import { createHash, timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import type { Services } from "../services.js";
import { statusOf } from "./status.js";

const BEARER = /^Bearer\s+(\S+)$/i;

function sameKey(given: string, expected: string): boolean {
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

export function createApp(services: Services): Hono {
  const app = new Hono();

  app.get("/healthz", (c) => c.json({ ok: true }));

  app.get("/api/status", (c) => {
    c.header("cache-control", "no-store");
    const given = BEARER.exec(c.req.header("authorization") ?? "")?.[1] ?? c.req.header("x-api-key") ?? "";
    if (!sameKey(given, services.settings.statusKey())) return c.json({ error: "A valid key is needed" }, 401);
    return c.json(statusOf(services));
  });

  app.onError((error, c) => {
    services.log.error("request failed", { path: c.req.path, error });
    return c.json({ error: "Something went wrong" }, 500);
  });

  return app;
}
