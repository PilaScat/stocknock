import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { csrf } from "hono/csrf";
import { HTTPException } from "hono/http-exception";
import { NONCE, secureHeaders } from "hono/secure-headers";
import { OrderError } from "../orders/orders.js";
import type { Services } from "../services.js";
import type { Asset } from "./assets.js";
import { viewFor, type Ctx, type Env } from "./http.js";
import { problemPage } from "./parts/problem.js";
import { accessRoutes } from "./routes/access.js";
import { itemRoutes } from "./routes/items.js";
import { orderRoutes } from "./routes/order.js";
import { ordersRoutes } from "./routes/orders.js";
import { purchaseRoutes } from "./routes/purchase.js";
import { settingsRoutes } from "./routes/settings.js";
import { shareRoutes } from "./routes/share.js";
import { isSharedPath, sharedProblem, sharedRoutes } from "./routes/shared.js";
import { statusOf } from "./status.js";
import { IMAGE_SERVICE } from "./parts/thumbnail.js";

const BEARER = /^Bearer\s+(\S+)$/i;
const MAX_BODY = 4 * 1024 * 1024;
const WORKER_POLICY = "default-src 'none'; img-src data:";
const ASSET_AGE = "public, max-age=31536000, immutable";

export interface AppOptions {
  assets?: ReadonlyMap<string, Asset>;
  trustProxy?: boolean;
}

function sameKey(given: string, expected: string): boolean {
  const [asked, known] = [Buffer.from(given), Buffer.from(expected)];
  return asked.length === known.length && timingSafeEqual(asked, known);
}

export function createApp(services: Services, { assets = new Map(), trustProxy = false }: AppOptions = {}): Hono<Env> {
  const app = new Hono<Env>();

  app.get("/healthz", (c) => c.json({ ok: true }));

  app.get("/api/status", (c) => {
    c.header("cache-control", "no-store");
    const given = BEARER.exec(c.req.header("authorization") ?? "")?.[1] ?? c.req.header("x-api-key") ?? "";
    if (!sameKey(given, services.settings.statusKey())) return c.json({ error: "A valid key is needed" }, 401);
    return c.json(statusOf(services));
  });

  app.get("/sw.js", (c) => {
    const worker = assets.get("sw.js");
    if (!worker) return c.notFound();
    return c.body(worker.body, 200, { "content-type": worker.type, "cache-control": "no-cache", "content-security-policy": WORKER_POLICY, "x-content-type-options": "nosniff" });
  });

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'self'", NONCE],
        styleSrc: ["'self'"],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        manifestSrc: ["'self'"],
        workerSrc: ["'self'"],
        imgSrc: ["'self'", IMAGE_SERVICE],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
      },
      referrerPolicy: "same-origin",
      strictTransportSecurity: false,
      xFrameOptions: "DENY",
    }),
  );

  app.get("/assets/:name", (c) => {
    const asset = assets.get(c.req.param("name"));
    if (!asset) return c.notFound();
    const isVersioned = c.req.query("v") !== undefined && services.version !== "dev";
    c.header("etag", asset.etag);
    c.header("cache-control", isVersioned ? ASSET_AGE : "public, no-cache");
    if (c.req.header("if-none-match") === asset.etag) return c.body(null, 304);
    return c.body(asset.body, 200, { "content-type": asset.type });
  });

  app.get("/manifest.webmanifest", (c) =>
    c.body(JSON.stringify(MANIFEST), 200, { "content-type": "application/manifest+json", "cache-control": "public, max-age=86400" }),
  );

  sharedRoutes(app, services);

  app.use(async (c, next) => {
    c.set("view", viewFor(c, services));
    await next();
  });
  app.use(csrf());
  app.use(bodyLimit({ maxSize: MAX_BODY, onError: (c) => problemPage(c as Ctx, 413) }));

  accessRoutes(app, services, trustProxy);

  app.use(async (c, next) => {
    if (c.get("view").signedIn) return next();
    if (!services.access.hasAdmin()) return c.redirect("/setup", 303);
    return c.redirect("/login", 303);
  });

  ordersRoutes(app, services);
  purchaseRoutes(app, services);
  orderRoutes(app, services);
  itemRoutes(app, services);
  shareRoutes(app, services);
  settingsRoutes(app, services, trustProxy);

  app.notFound((c) => problemPage(c, 404));

  app.onError((error, c) => {
    if (error instanceof OrderError && error.code === "missing") return problemPage(c, 404);
    if (error instanceof HTTPException && error.status === 403) return problemPage(c, 403);
    services.log.error("request failed", { path: c.req.path, error });
    return isSharedPath(c.req.path) ? sharedProblem(c, services, 500) : problemPage(c, 500);
  });

  return app;
}

const MANIFEST = {
  name: "Stocknock",
  short_name: "Stocknock",
  start_url: "/",
  display: "standalone",
  background_color: "#141415",
  theme_color: "#141415",
  icons: [
    { src: "/assets/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/assets/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/assets/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};
