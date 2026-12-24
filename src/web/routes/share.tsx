import type { Hono } from "hono";
import { LOCALES, LOCALE_NAMES, type Locale } from "../../i18n/index.js";
import type { CartLink } from "../../orders/carts.js";
import type { Order } from "../../orders/model.js";
import { SHARED_PRICES, defaultSharedPrices, pricesShown, shareMessage, sharedPricesFor, type SharedPrices } from "../../orders/share.js";
import type { SharedPage } from "../../orders/shared-pages.js";
import type { OrderSummary } from "../../orders/summary.js";
import type { Services } from "../../services.js";
import { REGIONS } from "../../store/regions.js";
import { Button, Check, Confirm, Group, Field, Icon, PageHead, Panel, areaClass, inputClass } from "../components.js";
import { attempt, isSecure, numberParam, page, setFlash, textOf, type Ctx, type Env } from "../http.js";
import { cx, type View } from "../view.js";

const OPTIONS_FORM = "share-options";

interface Options {
  prices: SharedPrices;
  locale: Locale;
}

interface Message {
  text: string;
  note: string | null;
}

function noteOn(cart: CartLink | null, order: Order, { available }: OrderSummary, view: View): string | null {
  const { share } = view.copy.ui;
  if (order.state !== "open") return null;
  if (cart !== null) return share.cart;
  return available === 0 ? share.nothing : share.noCart;
}

function linkTo({ token }: SharedPage, c: Ctx, { settings }: Services): string {
  const here = `${isSecure(c) ? "https" : "http"}://${c.req.header("host") ?? new URL(c.req.url).host}`;
  return `${settings.values().publicAddress || here}/shared/${token}`;
}

function OptionsForm({ order, summary, options, view }: { order: Order; summary: OrderSummary; options: Options; view: View }) {
  const { share } = view.copy.ui;
  const hasVat = REGIONS[order.store].taxCountries.length > 0;
  return (
    <form id={OPTIONS_FORM} method="post" action={`/orders/${order.id}/share`} data-share-form class="flex flex-col gap-6 rounded-xl border bg-card p-5 sm:p-6">
      <div>
        <Group legend={share.prices}>
          {sharedPricesFor(summary).map((choice) => (
            <Check type="radio" name="prices" value={choice} label={choice === "net" && !hasVat ? share.withoutTax : share.priceChoices[choice]} checked={choice === options.prices} />
          ))}
        </Group>
        <p class="mt-2 text-sm text-ink-2">{share.pricesHint}</p>
      </div>
      <Field id="locale" label={share.language}>
        <select id="locale" name="locale" class={inputClass}>
          {LOCALES.map((item) => (
            <option value={item} selected={item === options.locale}>
              {LOCALE_NAMES[item]}
            </option>
          ))}
        </select>
      </Field>
      <noscript>
        <Button label={share.prepare} />
      </noscript>
    </form>
  );
}

function LinkPanel({ order, link, view }: { order: Order; link: string | null; view: View }) {
  const { shared, actions } = view.copy.ui;
  const action = `/orders/${order.id}/shared-page`;
  return (
    <Panel id="shared-page" title={shared.title}>
      <div class="flex flex-col gap-4">
        <p class="text-sm text-ink-2">{shared.hint}</p>
        {link === null ? (
          <div>
            <Button form={OPTIONS_FORM} formaction={action} label={shared.create} />
          </div>
        ) : (
          <>
            <input id="shared-link" readonly value={link} aria-label={shared.link} class={cx(inputClass, "font-mono text-[13px]")} />
            <div class="flex flex-wrap items-center gap-2">
              <Button type="button" icon="copy" label={actions.copy} data-copy="shared-link" data-done={actions.copied} />
              <Confirm label={actions.delete} hint={shared.deleteHint} action={`${action}/delete`} cancel={actions.cancel} />
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

function MessagePanel({ message, view }: { message: Message | null; view: View }) {
  const { share, actions } = view.copy.ui;
  return (
    <Panel title={share.message}>
      <div id="shared" data-ready={message === null ? undefined : "true"} aria-live="polite" class="flex flex-col gap-4">
        {message === null ? (
          <p class="flex items-center gap-3 text-ink-2">
            <Icon name="loaderCircle" class="spin" />
            {share.preparing}
          </p>
        ) : (
          <>
            <textarea id="message" rows={18} aria-label={share.message} class={cx(areaClass, "text-sm")}>
              {message.text}
            </textarea>
            {message.note ? <p class="text-sm text-ink-2">{message.note}</p> : null}
            <div class="flex flex-wrap gap-2">
              <Button type="button" look="primary" icon="share" label={share.send} data-share-text="message" hidden />
              <Button type="button" icon="copy" label={actions.copy} data-copy="message" data-done={actions.copied} />
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

function sharePage(c: Ctx, services: Services, order: Order, summary: OrderSummary, options: Options, message: Message | null) {
  const view = c.get("view");
  const { ui } = view.copy;
  const current = services.sharedPages.of(order.id);
  const link = <LinkPanel order={order} link={current && linkTo(current, c, services)} view={view} />;
  return page(
    c,
    { title: ui.share.title, section: "orders" },
    <>
      <PageHead title={ui.share.title} back={{ href: `/orders/${order.id}`, label: order.name }} />
      {summary.lines.length === 0 ? (
        link
      ) : (
        <div class="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
          <OptionsForm order={order} summary={summary} options={options} view={view} />
          <div class="flex min-w-0 flex-col gap-6">
            {link}
            <MessagePanel message={message} view={view} />
          </div>
        </div>
      )}
    </>,
  );
}

export function shareRoutes(app: Hono<Env>, services: Services): void {
  const { orders, carts, sharedPages, clock, timeZone } = services;
  const localeIn = (text: string | undefined, view: View) => LOCALES.find((item) => item === text) ?? view.locale;

  function pricesFor(order: Order, summary: OrderSummary): SharedPrices {
    const current = sharedPages.of(order.id);
    return current === null ? defaultSharedPrices(order, summary) : pricesShown(current.prices, summary);
  }

  async function optionsIn(c: Ctx, order: Order, summary: OrderSummary): Promise<Options> {
    const form = await c.req.formData();
    const prices = SHARED_PRICES.find((choice) => choice === textOf(form, "prices")) ?? pricesFor(order, summary);
    return { prices, locale: localeIn(textOf(form, "locale"), c.get("view")) };
  }

  app.get("/orders/:id{[0-9]+}/share", (c) => {
    const order = orders.get(numberParam(c, "id"));
    const summary = orders.summary(order);
    if (summary.lines.length === 0 && sharedPages.of(order.id) === null) return c.redirect(`/orders/${order.id}`, 303);
    return sharePage(c, services, order, summary, { prices: pricesFor(order, summary), locale: localeIn(c.req.query("locale"), c.get("view")) }, null);
  });

  app.post("/orders/:id{[0-9]+}/share", async (c) => {
    const order = orders.get(numberParam(c, "id"));
    const summary = orders.summary(order);
    const options = await optionsIn(c, order, summary);
    if (sharedPages.of(order.id) !== null && options.prices !== pricesFor(order, summary)) sharedPages.save(order.id, options.prices);
    const cart = await carts.linkFor(order, summary);
    const text = shareMessage(order, summary, { ...options, cart, now: clock.now(), timeZone });
    return sharePage(c, services, order, summary, options, { text, note: noteOn(cart, order, summary, c.get("view")) });
  });

  app.post("/orders/:id{[0-9]+}/shared-page", async (c) => {
    const order = orders.get(numberParam(c, "id"));
    const { prices, locale } = await optionsIn(c, order, orders.summary(order));
    return attempt(c, `/orders/${order.id}/share?locale=${locale}`, () => {
      sharedPages.save(order.id, prices);
      setFlash(c, c.get("view").copy.ui.notices.saved);
    });
  });

  app.post("/orders/:id{[0-9]+}/shared-page/delete", (c) => {
    const order = orders.get(numberParam(c, "id"));
    return attempt(c, `/orders/${order.id}/share`, () => {
      sharedPages.remove(order.id);
      setFlash(c, c.get("view").copy.ui.notices.removed);
    });
  });
}
