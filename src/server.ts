import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { systemClock } from "./clock.js";
import { openDatabase } from "./db/database.js";
import { Apprise } from "./notify/apprise.js";
import { createServices } from "./services.js";
import { createApp } from "./web/app.js";
import { loadAssets } from "./web/assets.js";

const TICK_MS = 20_000;
const DEFAULT_PORT = 8791;
const PRIVATE_FILES = 0o077;

process.umask(PRIVATE_FILES);
const dataDir = process.env.DATA_DIR ?? "/data";
const port = Number(process.env.PORT) || DEFAULT_PORT;
mkdirSync(dataDir, { recursive: true });

const db = openDatabase(join(dataDir, "stocknock.db"));
const services = createServices({
  db,
  clock: systemClock,
  version: process.env.APP_VERSION ?? "dev",
  notifier: new Apprise({
    python: process.env.APPRISE_PYTHON ?? "python3",
    script: fileURLToPath(new URL("../bridge/apprise_bridge.py", import.meta.url)),
  }),
});

let ticking: Promise<void> | null = null;
function tick(): void {
  ticking ??= Promise.all([services.watcher.tick(), services.updates.refresh()])
    .then(() => undefined)
    .finally(() => (ticking = null));
}

const app = createApp(services, {
  assets: loadAssets(fileURLToPath(new URL("./public", import.meta.url))),
  trustProxy: process.env.TRUST_PROXY === "1",
});
const server = serve({ fetch: app.fetch, port, hostname: "0.0.0.0" });
const timer = setInterval(tick, TICK_MS);
services.log.info("started", { version: services.version, dataDir, port });
tick();

function stop(): void {
  clearInterval(timer);
  server.close();
  services.log.info("stopped");
  db.close();
  process.exit(0);
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
