import type { AuthenticationResponseJSON, RegistrationResponseJSON } from "@simplewebauthn/server";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Child } from "hono/jsx";
import type { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { CHALLENGE_MS } from "../../access/passkeys.js";
import { MAX_PASSWORD, MIN_PASSWORD } from "../../access/passwords.js";
import { SECOND } from "../../clock.js";
import type { Services } from "../../services.js";
import { Button, Field, inputClass } from "../components.js";
import { endSession, isSecure, page, problemText, setFlash, startSession, textOf, type Ctx, type Env } from "../http.js";
import type { View } from "../view.js";

const CHALLENGE_COOKIE = "stocknock_challenge";
export const RESET_COMMAND = "docker exec stocknock node dist/reset-password.js";

export function PasswordFields({ view }: { view: View }) {
  const { access } = view.copy.ui;
  const limits = { required: true, minlength: MIN_PASSWORD, maxlength: MAX_PASSWORD, autocomplete: "new-password" };
  return (
    <>
      <Field id="password" label={access.newPassword} hint={access.length(MIN_PASSWORD)}>
        <input id="password" name="password" type="password" class={inputClass} {...limits} />
      </Field>
      <Field id="repeat" label={access.repeat}>
        <input id="repeat" name="repeat" type="password" class={inputClass} {...limits} />
      </Field>
    </>
  );
}

function Entry({ title, hint, children }: { title: string; hint?: string; children: Child }) {
  return (
    <div class="mx-auto flex w-full max-w-96 flex-col gap-6 pt-4 sm:pt-16">
      <div>
        <h1 class="text-[28px] leading-9 font-medium">{title}</h1>
        {hint ? <p class="mt-2 text-ink-2">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

function setupPage(c: Ctx, problem: string | null) {
  const view = c.get("view");
  const { access } = view.copy.ui;
  return page(
    c,
    { title: access.setupTitle, status: problem ? 400 : 200, flash: problem ? { tone: "danger", text: problem } : null },
    <Entry title={access.setupTitle} hint={access.setupHint}>
      <form method="post" action="/setup" class="flex flex-col gap-4">
        <input type="text" name="username" value="admin" autocomplete="username" hidden />
        <PasswordFields view={view} />
        <Button look="primary" label={access.create} class="mt-2" />
      </form>
    </Entry>,
  );
}

function loginPage(c: Ctx, hasPasskeys: boolean, problem: string | null, status: 200 | 401 | 429 = 200) {
  const { access, errors, settings } = c.get("view").copy.ui;
  return page(
    c,
    { title: access.signInTitle, status, flash: problem ? { tone: "danger", text: problem } : null },
    <Entry title={access.signInTitle}>
      {hasPasskeys ? (
        <div data-passkey-area hidden class="flex flex-col gap-4">
          <Button type="button" look="primary" icon="fingerprint" label={access.withPasskey} data-passkey-login data-failure={errors.passkey} />
          <p data-passkey-problem role="alert" hidden class="text-sm text-danger"></p>
          <p class="flex items-center gap-3 text-sm text-ink-2 before:h-px before:flex-1 before:bg-hairline after:h-px after:flex-1 after:bg-hairline">{access.or}</p>
        </div>
      ) : null}
      {hasPasskeys ? (
        <p data-passkey-blocked hidden class="text-sm text-ink-2">
          {settings.needsHttps}
        </p>
      ) : null}
      <form method="post" action="/login" class="flex flex-col gap-4">
        <input type="text" name="username" value="admin" autocomplete="username" hidden />
        <Field id="password" label={access.password}>
          <input id="password" name="password" type="password" required maxlength={MAX_PASSWORD} autocomplete="current-password" class={inputClass} />
        </Field>
        <Button look={hasPasskeys ? "secondary" : "primary"} label={access.signIn} />
      </form>
      <details class="text-sm text-ink-2">
        <summary class="inline-flex h-8 items-center underline underline-offset-4 hover:text-ink">{access.lost}</summary>
        <p class="mt-2">{access.lostHint}</p>
        <code class="mt-2 block rounded-lg border bg-raised px-3 py-2 font-mono text-[13px] break-words text-ink">{RESET_COMMAND}</code>
      </details>
    </Entry>,
  );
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

export function setChallenge(c: Ctx, challenge: string): void {
  setCookie(c, CHALLENGE_COOKIE, challenge, { path: "/", httpOnly: true, sameSite: "Strict", secure: isSecure(c), maxAge: CHALLENGE_MS / SECOND });
}

export function takeChallenge(c: Ctx): string | undefined {
  const challenge = getCookie(c, CHALLENGE_COOKIE);
  deleteCookie(c, CHALLENGE_COOKIE, { path: "/" });
  return challenge;
}

export function originOf(c: Ctx): string {
  return c.req.header("origin") ?? new URL(c.req.url).origin;
}

export function accessRoutes(app: Hono<Env>, services: Services, trustProxy: boolean): void {
  const { access, lockout, passkeys, settings, log } = services;

  app.get("/setup", (c) => (access.hasAdmin() ? c.redirect("/", 303) : setupPage(c, null)));

  app.post("/setup", async (c) => {
    if (access.hasAdmin()) return c.redirect("/login", 303);
    const { copy, locale } = c.get("view");
    const form = await c.req.formData();
    if (textOf(form, "password") !== textOf(form, "repeat")) return setupPage(c, copy.ui.errors.mismatch);
    try {
      await access.create(textOf(form, "password"));
    } catch (error) {
      const problem = problemText(error, copy);
      if (problem === null) throw error;
      return setupPage(c, problem);
    }
    settings.save({ language: locale });
    startSession(c, services);
    return c.redirect("/", 303);
  });

  app.get("/login", (c) => {
    if (!access.hasAdmin()) return c.redirect("/setup", 303);
    return c.get("view").signedIn ? c.redirect("/", 303) : loginPage(c, passkeys.list().length > 0, null);
  });

  app.post("/login", async (c) => {
    const { errors } = c.get("view").copy.ui;
    const hasPasskeys = passkeys.list().length > 0;
    const address = addressOf(c, trustProxy);
    if (!lockout.tryOnce(address)) {
      log.warn("sign in locked", { address });
      return loginPage(c, hasPasskeys, errors.locked, 429);
    }
    if (!(await access.matches(textOf(await c.req.formData(), "password")))) return loginPage(c, hasPasskeys, errors.wrong, 401);
    lockout.succeeded(address);
    startSession(c, services);
    return c.redirect("/", 303);
  });

  app.post("/login/passkey/options", async (c) => {
    const options = await passkeys.loginOptions(originOf(c));
    setChallenge(c, options.challenge);
    return c.json(options);
  });

  app.post("/login/passkey", async (c) => {
    const challenge = takeChallenge(c);
    const isAccepted = await answerIsGood(services, async () => passkeys.login(challenge, await c.req.json<AuthenticationResponseJSON>()));
    if (!isAccepted) return c.json({ ok: false }, 401);
    startSession(c, services);
    return c.json({ ok: true });
  });

  app.post("/logout", (c) => {
    endSession(c, services);
    return c.redirect("/login", 303);
  });
}

export function passkeyRoutes(app: Hono<Env>, services: Services): void {
  const { passkeys } = services;

  app.post("/settings/passkeys/options", async (c) => {
    const options = await passkeys.registrationOptions(originOf(c));
    setChallenge(c, options.challenge);
    return c.json(options);
  });

  app.post("/settings/passkeys", async (c) => {
    const challenge = takeChallenge(c);
    const isAccepted = await answerIsGood(services, async () => {
      const { name, response } = await c.req.json<{ name: string; response: RegistrationResponseJSON }>();
      return passkeys.register(originOf(c), challenge, String(name), response);
    });
    if (!isAccepted) return c.json({ ok: false }, 400);
    setFlash(c, c.get("view").copy.ui.notices.passkeyAdded);
    return c.json({ ok: true });
  });
}

async function answerIsGood({ log }: Services, verify: () => Promise<boolean>): Promise<boolean> {
  try {
    return await verify();
  } catch (error) {
    log.warn("passkey not accepted", { error });
    return false;
  }
}
