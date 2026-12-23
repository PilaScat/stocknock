import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { html } from "hono/html";
import type { Child } from "hono/jsx";
import type { SecureHeadersVariables } from "hono/secure-headers";
import { ZodError, type ZodType } from "zod";
import { AccessError, SESSION_MS } from "../access/access.js";
import { SECOND } from "../clock.js";
import { copyFor, type Copy, type Locale } from "../i18n/index.js";
import { DestinationError } from "../notify/destinations.js";
import { OrderError } from "../orders/orders.js";
import type { Services } from "../services.js";
import { Layout, type Section } from "./layout.js";
import type { Flash, View } from "./view.js";

export interface Env {
  Variables: SecureHeadersVariables & { view: View };
}
export type Ctx = Context<Env>;

const SESSION_COOKIE = "stocknock_session";
const FLASH_COOKIE = "stocknock_flash";
const FLASH_SECONDS = 60;
const MAX_FLASH = 600;

export function isSecure(c: Ctx): boolean {
  return c.req.header("x-forwarded-proto") === "https" || (c.req.header("origin") ?? c.req.url).startsWith("https:");
}

export function addressOf(c: Ctx, trustProxy: boolean): string {
  const forwarded = trustProxy ? c.req.header("x-forwarded-for")?.split(",").at(-1)?.trim() : undefined;
  if (forwarded) return forwarded;
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

export function sessionToken(c: Ctx): string | undefined {
  return getCookie(c, SESSION_COOKIE);
}

export function startSession(c: Ctx, services: Services): void {
  const maxAge = SESSION_MS / SECOND;
  setCookie(c, SESSION_COOKIE, services.access.openSession(), { path: "/", httpOnly: true, sameSite: "Lax", secure: isSecure(c), maxAge });
}

export function endSession(c: Ctx, services: Services): void {
  services.access.closeSession(sessionToken(c));
  deleteCookie(c, SESSION_COOKIE, { path: "/" });
}

export function setFlash(c: Ctx, text: string, tone: Flash["tone"] = "info"): void {
  const value = JSON.stringify({ tone, text: text.slice(0, MAX_FLASH) });
  setCookie(c, FLASH_COOKIE, value, { path: "/", httpOnly: true, sameSite: "Lax", secure: isSecure(c), maxAge: FLASH_SECONDS });
}

function takeFlash(c: Ctx): Flash | null {
  const value = getCookie(c, FLASH_COOKIE);
  if (value === undefined) return null;
  deleteCookie(c, FLASH_COOKIE, { path: "/" });
  try {
    const { tone, text } = JSON.parse(value) as Partial<Flash>;
    return typeof text === "string" ? { tone: tone === "danger" ? "danger" : "info", text } : null;
  } catch {
    return null;
  }
}

function unreachedBy({ destinations, outbox }: Services): string[] {
  const failing = new Set(outbox.waiting().flatMap(({ destinationId, failure }) => (failure ? [destinationId] : [])));
  if (failing.size === 0) return [];
  return destinations.list().flatMap(({ id, name }) => (failing.has(id) ? [name] : []));
}

export function strangerView(c: Ctx, { timeZone, clock, version }: Services, locale: Locale): View {
  return { copy: copyFor(locale), locale, timeZone, now: clock.now(), nonce: c.get("secureHeadersNonce") ?? "", version, newerVersion: null, signedIn: false, unreached: [], flash: null };
}

export function viewFor(c: Ctx, services: Services): View {
  const locale = services.settings.pageLocale(c.req.header("accept-language"));
  const signedIn = services.access.isOpen(sessionToken(c));
  return { ...strangerView(c, services, locale), newerVersion: services.updates.newer(), signedIn, unreached: signedIn ? unreachedBy(services) : [] };
}

export interface PageOptions {
  title: string;
  section?: Section;
  reloadAfterMs?: number;
  flash?: Flash | null;
  status?: 200 | 400 | 401 | 403 | 404 | 413 | 429 | 500;
}

export function page(c: Ctx, { title, section = null, reloadAfterMs, flash, status = 200 }: PageOptions, children: Child): Response | Promise<Response> {
  const view = { ...c.get("view"), flash: flash ?? takeFlash(c) };
  c.header("cache-control", "no-store");
  return c.html(
    html`<!doctype html>${(
        <Layout title={title} section={section} view={view} reloadAfterMs={reloadAfterMs}>
          {children}
        </Layout>
      )}`,
    status,
  );
}

export function problemText(error: unknown, { ui }: Copy): string | null {
  if (error instanceof ZodError) return ui.errors.invalid;
  if (error instanceof AccessError) return ui.errors[error.code];
  if (error instanceof DestinationError) return ui.errors[error.code];
  if (!(error instanceof OrderError)) return null;
  const text = ui.errors[error.code];
  return error.detail === null ? text : `${text}: ${error.detail}`;
}

export async function attempt(c: Ctx, back: string, run: () => Promise<string | void> | string | void): Promise<Response> {
  try {
    return c.redirect((await run()) ?? back, 303);
  } catch (error) {
    const isGone = error instanceof OrderError && error.code === "missing";
    const text = isGone ? null : problemText(error, c.get("view").copy);
    if (text === null) throw error;
    setFlash(c, text, "danger");
    return c.redirect(back, 303);
  }
}

export async function answerJson<Input>(c: Ctx, schema: ZodType<Input>, run: (input: Input) => Record<string, unknown>): Promise<Response> {
  try {
    return c.json(run(schema.parse(await c.req.json().catch(() => null))));
  } catch (error) {
    const text = problemText(error, c.get("view").copy);
    if (text === null) throw error;
    return c.json({ error: text }, 400);
  }
}

export function numberParam(c: Ctx, name: string): number {
  return Number(c.req.param(name));
}

export function textOf(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

export function textsOf(form: FormData, name: string): string[] {
  return form.getAll(name).filter((value) => typeof value === "string");
}

export function background(services: Services, job: Promise<unknown>): void {
  job.catch((error: unknown) => services.log.error("background job failed", { error }));
}
