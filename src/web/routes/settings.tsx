import type { Hono } from "hono";
import type { Child } from "hono/jsx";
import { z } from "zod";
import { MINUTE } from "../../clock.js";
import { LOCALE_NAMES, copyFor, type Copy } from "../../i18n/index.js";
import type { Services } from "../../services.js";
import { AUTOMATIC, LANGUAGE_CHOICES, MAX_INTERVAL_MINUTES, MAX_STORE_ALERT_HOURS, isSiteAddress } from "../../settings.js";
import { MIN_INTERVAL_MS } from "../../store/schedule.js";
import { MAX_PASSKEY_NAME } from "../../access/passkeys.js";
import { MAX_PASSWORD } from "../../access/passwords.js";
import { DestinationError, MAX_ADDRESS, MAX_DESTINATION_NAME } from "../../notify/destinations.js";
import type { Failure } from "../../notify/message.js";
import { Button, Check, Confirm, Field, LinkButton, PageHead, Panel, boxClass, inputClass, linkClass } from "../components.js";
import { addressOf, answerJson, attempt, background, numberParam, page, setFlash, startSession, textOf, type Ctx, type Env } from "../http.js";
import { ImportForm } from "../parts/import-form.js";
import { cx, date, type View } from "../view.js";
import { PasswordFields, passkeyRoutes } from "./access.js";

const FORMATS_PAGE = "https://appriseit.com/services/";
const MIN_MINUTES = MIN_INTERVAL_MS / MINUTE;
const deviceSchema = z.object({ endpoint: z.string() });
const renewalSchema = deviceSchema.extend({ subscription: z.unknown() });
const listClass = "divide-y";
const timeClass = cx(boxClass, "w-28 tabular-nums");
const rowClass = "flex flex-wrap items-center gap-x-4 gap-y-2 py-3";

function SettingsSection({ title, hint, id, children }: { title: string; hint?: Child; id?: string; children: Child }) {
  return (
    <section id={id} class="grid items-start gap-x-10 gap-y-3 lg:grid-cols-[280px_minmax(0,1fr)]">
      <div class="lg:pt-6">
        <h2 class="text-lg font-medium">{title}</h2>
        {hint ? <p class="mt-1 text-sm text-ink-2">{hint}</p> : null}
      </div>
      <Panel>{children}</Panel>
    </section>
  );
}

function Checks({ services, view }: { services: Services; view: View }) {
  const { settings: text, actions } = view.copy.ui;
  const { intervalMinutes, language } = services.settings.values();
  return (
    <SettingsSection title={text.checks}>
      <form method="post" action="/settings" class="flex flex-col items-start gap-5">
        <Field id="interval" label={text.interval} hint={text.intervalHint(MIN_MINUTES)}>
          <input id="interval" name="interval" type="number" min={MIN_MINUTES} max={MAX_INTERVAL_MINUTES} step={1} required inputmode="numeric" value={String(intervalMinutes)} class={cx(boxClass, "w-28 tabular-nums")} />
        </Field>
        <Field id="language" label={text.language} hint={text.languageHint}>
          <select id="language" name="language" class={cx(boxClass, "w-56")}>
            {LANGUAGE_CHOICES.map((choice) => (
              <option value={choice} selected={choice === language}>
                {choice === AUTOMATIC ? text.automatic : LOCALE_NAMES[choice]}
              </option>
            ))}
          </select>
        </Field>
        <Button look="primary" label={actions.save} />
      </form>
    </SettingsSection>
  );
}

function failureText({ kind, error }: Failure, { ui }: Copy): string {
  return kind === "refused" ? error : ui.errors[kind];
}

function DestinationsSection({ services, view }: { services: Services; view: View }) {
  const { settings: text, actions, errors } = view.copy.ui;
  const destinations = services.destinations.list();
  const quietEnd = services.quiet.end();
  const waiting = new Map(services.outbox.waiting().map((item) => [item.destinationId, item]));
  return (
    <SettingsSection
      id="destinations"
      title={text.destinations}
      hint={
        <>
          {text.destinationsHint},{" "}
          <a href={FORMATS_PAGE} target="_blank" rel="noopener noreferrer" class={linkClass}>
            {text.formats.toLowerCase()}
          </a>
        </>
      }
    >
      {destinations.length === 0 ? (
        <p class="text-ink-2">{text.noDestinations}</p>
      ) : (
        <ul class={cx(listClass, "-mt-3")}>
          {destinations.map(({ id, name, kind, address }) => {
            const unsent = waiting.get(id);
            return (
              <li class={rowClass}>
                <span class="min-w-0 flex-1 basis-52">
                  <span class="block font-medium break-words">{name}</span>
                  {kind === "device" ? <span class="block text-sm text-ink-2">{text.device(address)}</span> : <span class="block font-mono text-[13px] text-ink-2">{address}</span>}
                  {unsent ? (
                    <span class={cx("block text-sm", unsent.failure ? "text-danger" : "text-ink-2")}>
                      {[text.waiting(unsent.messages), quietEnd && text.quietUntil(quietEnd), unsent.failure && failureText(unsent.failure, view.copy)].filter(Boolean).join(", ")}
                    </span>
                  ) : null}
                </span>
                <span class="flex items-center gap-1">
                  <form method="post" action={`/settings/destinations/${id}/test`}>
                    <Button look="quiet" icon="send" label={text.test} />
                  </form>
                  <Confirm label={actions.delete} action={`/settings/destinations/${id}/delete`} cancel={actions.cancel} />
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <p data-device-blocked hidden class="mt-3 border-t pt-5 text-sm text-ink-2">
        {text.deviceNeeds}
      </p>
      <form
        method="post"
        action="/settings/destinations/device"
        data-device-form
        data-key={services.push.publicKey()}
        data-problem="device-problem"
        data-failure={errors.device}
        data-denied={errors.denied}
        hidden
        class="mt-3 flex flex-wrap items-end gap-2 border-t pt-6"
      >
        <input type="hidden" name="subscription" />
        <input type="hidden" name="previous" />
        <Field id="device-name" label={text.deviceName} class="w-full max-w-64">
          <input id="device-name" name="name" required maxlength={MAX_DESTINATION_NAME} autocomplete="off" class={inputClass} />
        </Field>
        <Button icon="bell" label={text.addDevice} />
        <p id="device-problem" role="alert" hidden class="w-full text-sm text-danger"></p>
      </form>
      <form method="post" action="/settings/destinations" class="mt-6 grid items-start gap-4 border-t pt-6 sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)]">
        <Field id="destination-name" label={text.destinationName}>
          <input id="destination-name" name="name" required maxlength={MAX_DESTINATION_NAME} autocomplete="off" class={inputClass} />
        </Field>
        <Field id="destination-url" label={text.address}>
          <input id="destination-url" name="url" required maxlength={MAX_ADDRESS} autocomplete="off" spellcheck={false} class={cx(inputClass, "font-mono text-[13px]")} />
        </Field>
        <div class="sm:col-span-2">
          <Button icon="plus" label={text.addDestination} />
        </div>
      </form>
    </SettingsSection>
  );
}

function AlertOption({ name, label, hint, checked, children }: { name: string; label: string; hint: string; checked: boolean; children: Child }) {
  return (
    <div role="group" aria-label={label} class="py-6 first:pt-0">
      <Check name={name} label={label} checked={checked} />
      <div class="pl-7">
        <p class="text-sm text-ink-2">{hint}</p>
        <div class="mt-4 flex flex-wrap gap-4">{children}</div>
      </div>
    </div>
  );
}

function AlertOptionsSection({ services, view }: { services: Services; view: View }) {
  const { settings: text, actions } = view.copy.ui;
  const { storeAlert, storeAlertHours, quietHours, quietFrom, quietTo, dailySummary, summaryAt, summaryAlsoAt } = services.settings.values();
  return (
    <SettingsSection id="alert-options" title={text.alertOptions}>
      <form method="post" action="/settings/alerts">
        <div class="divide-y">
          <AlertOption name="storeAlert" label={text.storeAlert} hint={text.storeAlertHint} checked={storeAlert}>
            <Field id="store-alert-hours" label={text.storeAlertHours}>
              <input id="store-alert-hours" name="storeAlertHours" type="number" min={1} max={MAX_STORE_ALERT_HOURS} step={1} required inputmode="numeric" value={String(storeAlertHours)} class={cx(boxClass, "w-28 tabular-nums")} />
            </Field>
          </AlertOption>
          <AlertOption name="quietHours" label={text.quietHours} hint={text.quietHint} checked={quietHours}>
            <Field id="quiet-from" label={text.quietFrom}>
              <input id="quiet-from" name="quietFrom" type="time" required value={quietFrom} class={timeClass} />
            </Field>
            <Field id="quiet-to" label={text.quietTo}>
              <input id="quiet-to" name="quietTo" type="time" required value={quietTo} class={timeClass} />
            </Field>
          </AlertOption>
          <AlertOption name="dailySummary" label={text.dailySummary} hint={text.summaryHint} checked={dailySummary}>
            <Field id="summary-at" label={text.summaryAt}>
              <input id="summary-at" name="summaryAt" type="time" required value={summaryAt} class={timeClass} />
            </Field>
            <Field id="summary-also-at" label={text.summaryAlsoAt}>
              <input id="summary-also-at" name="summaryAlsoAt" type="time" value={summaryAlsoAt} class={timeClass} />
            </Field>
          </AlertOption>
        </div>
        <Button label={actions.save} />
      </form>
    </SettingsSection>
  );
}

function SharedPagesSection({ services, view }: { services: Services; view: View }) {
  const { settings: text, actions } = view.copy.ui;
  return (
    <SettingsSection title={text.sharedPages} hint={text.sharedPagesHint}>
      <form method="post" action="/settings/shared-pages" class="flex flex-col items-start gap-5">
        <Field id="public-address" label={text.publicAddress} hint={text.publicAddressHint} class="w-full max-w-96">
          <input id="public-address" name="publicAddress" inputmode="url" maxlength={MAX_ADDRESS} autocomplete="off" spellcheck={false} value={services.settings.values().publicAddress} class={cx(inputClass, "font-mono text-[13px]")} />
        </Field>
        <Button label={actions.save} />
      </form>
    </SettingsSection>
  );
}

function AccessSection({ services, view }: { services: Services; view: View }) {
  const { settings: text, actions, access, errors } = view.copy.ui;
  const passkeys = services.passkeys.list();
  return (
    <SettingsSection title={text.security}>
      <h3 class="font-medium">{text.passkeys}</h3>
      {passkeys.length === 0 ? (
        <p class="mt-2 text-ink-2">{text.noPasskeys}</p>
      ) : (
        <ul class={cx(listClass, "mt-1")}>
          {passkeys.map(({ id, name, site, usedAt }) => (
            <li class={rowClass}>
              <span class="min-w-0 flex-1 basis-52">
                <span class="block font-medium break-words">{name}</span>
                <span class="block text-sm break-words text-ink-2">
                  {[text.passkeyFor(site), usedAt === null ? text.neverUsed : text.lastUsed(date(view, usedAt))].join(", ")}
                </span>
              </span>
              <Confirm label={actions.delete} action={`/settings/passkeys/${id}/delete`} cancel={actions.cancel} />
            </li>
          ))}
        </ul>
      )}
      <p data-passkey-blocked hidden class="mt-3 text-sm text-ink-2">
        {text.needsHttps}
      </p>
      <form data-passkey-area data-passkey-form data-problem="passkey-problem" data-failure={errors.passkey} hidden class="mt-3 flex flex-wrap items-end gap-2">
        <Field id="passkey-name" label={text.passkeyName} class="w-full max-w-64">
          <input id="passkey-name" name="name" required maxlength={MAX_PASSKEY_NAME} autocomplete="off" class={inputClass} />
        </Field>
        <Button icon="fingerprint" label={text.addPasskey} />
        <p id="passkey-problem" role="alert" hidden class="w-full text-sm text-danger"></p>
      </form>
      <details class="mt-6 border-t pt-5">
        <summary class={cx(linkClass, "inline-block")}>{text.changePassword}</summary>
        <form method="post" action="/settings/password" class="mt-4 flex max-w-80 flex-col gap-4">
          <input type="text" name="username" value="admin" autocomplete="username" hidden />
          <Field id="current" label={access.currentPassword}>
            <input id="current" name="current" type="password" required maxlength={MAX_PASSWORD} autocomplete="current-password" class={inputClass} />
          </Field>
          <PasswordFields view={view} />
          <div>
            <Button label={text.changePassword} />
          </div>
        </form>
      </details>
    </SettingsSection>
  );
}

function StatusSection({ services, view }: { services: Services; view: View }) {
  const { settings: text, actions } = view.copy.ui;
  return (
    <SettingsSection title={text.status} hint={text.statusHint}>
      <code class="font-mono text-[13px]">GET /api/status</code>
      <Field id="status-key" label={text.key} class="mt-4">
        <span class="flex gap-2">
          <input id="status-key" type="password" readonly value={services.settings.statusKey()} autocomplete="off" class={cx(inputClass, "font-mono text-[13px]")} />
          <Button type="button" icon="copy" label={actions.copy} data-copy="status-key" data-done={actions.copied} />
        </span>
      </Field>
      <div class="mt-2 -ml-2 flex">
        <Confirm label={text.renew} hint={text.renewHint} action="/settings/key" cancel={actions.cancel} icon="refreshCw" opens="above" />
      </div>
    </SettingsSection>
  );
}

function settingsPage(c: Ctx, services: Services) {
  const view = c.get("view");
  const { settings: text, form, order } = view.copy.ui;
  return page(
    c,
    { title: text.title, section: "settings" },
    <>
      <PageHead title={text.title} />
      <div class="flex flex-col gap-8 lg:gap-10">
        <Checks services={services} view={view} />
        <DestinationsSection services={services} view={view} />
        <AlertOptionsSection services={services} view={view} />
        <SharedPagesSection services={services} view={view} />
        <AccessSection services={services} view={view} />
        <StatusSection services={services} view={view} />
        <SettingsSection title={text.exportAll}>
          <LinkButton href="/export" icon="download" label={order.export} />
        </SettingsSection>
        <SettingsSection title={form.import} hint={form.importHint}>
          <ImportForm view={view} back="/settings" />
        </SettingsSection>
      </div>
    </>,
  );
}

export function settingsRoutes(app: Hono<Env>, services: Services, trustProxy: boolean): void {
  const { settings, destinations, outbox, push, passkeys, access, lockout, log } = services;

  app.get("/settings", (c) => settingsPage(c, services));

  app.post("/settings", async (c) => {
    const form = await c.req.formData();
    return attempt(c, "/settings", () => {
      const language = LANGUAGE_CHOICES.find((choice) => choice === textOf(form, "language"));
      const browser = c.req.header("accept-language");
      settings.save({ intervalMinutes: Number(textOf(form, "interval")), ...(language ? { language } : {}) });
      settings.rememberBrowser(browser);
      setFlash(c, copyFor(settings.pageLocale(browser)).ui.notices.saved);
    });
  });

  app.post("/settings/alerts", async (c) => {
    const form = await c.req.formData();
    const { errors, notices } = c.get("view").copy.ui;
    const [quietFrom, quietTo] = [textOf(form, "quietFrom"), textOf(form, "quietTo")];
    return attempt(c, "/settings", () => {
      if (quietFrom === quietTo) return setFlash(c, errors.sameTimes, "danger");
      settings.save({
        storeAlert: form.has("storeAlert"),
        storeAlertHours: Number(textOf(form, "storeAlertHours")),
        quietHours: form.has("quietHours"),
        quietFrom,
        quietTo,
        dailySummary: form.has("dailySummary"),
        summaryAt: textOf(form, "summaryAt"),
        summaryAlsoAt: textOf(form, "summaryAlsoAt"),
      });
      setFlash(c, notices.saved);
    });
  });

  app.post("/settings/shared-pages", async (c) => {
    const form = await c.req.formData();
    const { errors, notices } = c.get("view").copy.ui;
    const publicAddress = textOf(form, "publicAddress");
    return attempt(c, "/settings", () => {
      if (!isSiteAddress(publicAddress)) return setFlash(c, errors.site, "danger");
      settings.save({ publicAddress });
      setFlash(c, notices.saved);
    });
  });

  app.post("/settings/destinations", async (c) => {
    const form = await c.req.formData();
    return attempt(c, "/settings", async () => {
      await destinations.add({ name: textOf(form, "name"), url: textOf(form, "url") }).catch((error: unknown) => {
        if (error instanceof DestinationError && error.code === "silent") log.warn("destination not checked", { error });
        throw error;
      });
      setFlash(c, c.get("view").copy.ui.notices.saved);
    });
  });

  app.post("/settings/destinations/device", async (c) => {
    const form = await c.req.formData();
    return attempt(c, "/settings", () => {
      destinations.addDevice({ name: textOf(form, "name"), subscription: textOf(form, "subscription"), previous: textOf(form, "previous") });
      setFlash(c, c.get("view").copy.ui.notices.saved);
    });
  });

  app.post("/settings/destinations/device/state", (c) =>
    answerJson(c, deviceSchema, ({ endpoint }) => ({ state: destinations.deviceState(endpoint), key: push.publicKey() })),
  );

  app.post("/settings/destinations/device/renew", (c) =>
    answerJson(c, renewalSchema, ({ endpoint, subscription }) => {
      const state = destinations.deviceState(endpoint);
      const destinationId = destinations.renewDevice({ endpoint, subscription: JSON.stringify(subscription) });
      log.info("device renewed", { destinationId, state });
      background(services, outbox.deliver());
      return { ok: true };
    }),
  );

  app.post("/settings/destinations/:id{[0-9]+}/test", (c) =>
    attempt(c, "/settings", async () => {
      const { copy, locale } = c.get("view");
      const id = numberParam(c, "id");
      const result = await destinations.sendTest(id, locale);
      const name = destinations.list().find((destination) => destination.id === id)?.name ?? "";
      if (result.ok) return setFlash(c, copy.ui.settings.tested(name));
      log.warn("test message not sent", { error: result.error });
      setFlash(c, `${copy.ui.errors.notSent}: ${failureText(result, copy)}`, "danger");
    }),
  );

  app.post("/settings/destinations/:id{[0-9]+}/delete", (c) =>
    attempt(c, "/settings", () => {
      destinations.remove(numberParam(c, "id"));
      setFlash(c, c.get("view").copy.ui.notices.removed);
    }),
  );

  passkeyRoutes(app, services);

  app.post("/settings/passkeys/:id{[0-9]+}/delete", (c) =>
    attempt(c, "/settings", () => {
      passkeys.remove(numberParam(c, "id"));
      setFlash(c, c.get("view").copy.ui.notices.removed);
    }),
  );

  app.post("/settings/password", async (c) => {
    const { errors, notices } = c.get("view").copy.ui;
    const form = await c.req.formData();
    const address = addressOf(c, trustProxy);
    return attempt(c, "/settings", async () => {
      if (textOf(form, "password") !== textOf(form, "repeat")) return setFlash(c, errors.mismatch, "danger");
      if (!lockout.tryOnce(address)) return setFlash(c, errors.locked, "danger");
      if (!(await access.matches(textOf(form, "current")))) return setFlash(c, errors.wrong, "danger");
      lockout.succeeded(address);
      await access.change(textOf(form, "password"));
      startSession(c, services);
      setFlash(c, notices.passwordChanged);
    });
  });

  app.post("/settings/key", (c) =>
    attempt(c, "/settings", () => {
      settings.renewStatusKey();
      setFlash(c, c.get("view").copy.ui.notices.keyRenewed);
    }),
  );
}
