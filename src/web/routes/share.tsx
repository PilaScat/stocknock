import type { Hono } from "hono";
import { LOCALES, LOCALE_NAMES, type Locale } from "../../i18n/index.js";
import type { CartLink } from "../../orders/carts.js";
import type { Order } from "../../orders/model.js";
import { SHARED_PRICES, defaultSharedPrices, shareMessage, sharedPricesFor, type SharedPrices } from "../../orders/share.js";
import { PAGE_PRICES, defaultPagePrices, pagePricesFor, pricesOnPage, type PagePrices, type SharedPage } from "../../orders/shared-pages.js";
import type { OrderSummary } from "../../orders/summary.js";
import type { Services } from "../../services.js";
import { REGIONS } from "../../store/regions.js";
import { Button, Check, Confirm, Field, Group, Icon, PageHead, Panel, areaClass, inputClass } from "../components.js";
import { attempt, isSecure, numberParam, page, setFlash, textOf, type Ctx, type Env } from "../http.js";
import { cx, type View } from "../view.js";

interface Shared {
  prices: SharedPrices;
  locale: Locale;
  message: string | null;
  note: string | null;
}

function noteOn(cart: CartLink | null, order: Order, { available }: OrderSummary, view: View): string | null {
  const { share } = view.copy.ui;
  if (order.state !== "open") return null;
  if (cart !== null) return share.cart;
  return available === 0 ? share.nothing : share.noCart;
}

function PriceChoices({ order, choices, chosen, view }: { order: Order; choices: readonly PagePrices[]; chosen: PagePrices; view: View }) {
  const { share } = view.copy.ui;
  const hasVat = REGIONS[order.store].taxCountries.length > 0;
  return (
    <Group legend={share.prices}>
      {choices.map((choice) => (
        <Check type="radio" name="prices" value={choice} label={choice === "net" && !hasVat ? share.withoutTax : share.priceChoices[choice]} checked={choice === chosen} />
      ))}
    </Group>
  );
}

function linkTo({ token }: SharedPage, c: Ctx, { settings }: Services): string {
  const here = `${isSecure(c) ? "https" : "http"}://${c.req.header("host") ?? new URL(c.req.url).host}`;
  return `${settings.values().publicAddress || here}/shared/${token}`;
}

function SharedPageBox({ order, summary, current, link, view }: { order: Order; summary: OrderSummary; current: SharedPage | null; link: string | null; view: View }) {
  const { shared, actions } = view.copy.ui;
  const action = `/orders/${order.id}/shared-page`;
  const chosen = current === null ? defaultPagePrices(order, summary) : pricesOnPage(current.prices, summary);
  return (
    <section id="shared-page" class="rounded-xl border bg-card p-5 sm:p-6">
      <h2 class="text-lg font-medium">{shared.title}</h2>
      <p class="mt-1 text-sm text-ink-2">{shared.hint}</p>
      {link === null ? null : (
        <Field id="shared-link" label={shared.link} class="mt-5">
          <span class="flex gap-2">
            <input id="shared-link" readonly value={link} class={cx(inputClass, "font-mono text-[13px]")} />
            <Button type="button" icon="copy" label={actions.copy} data-copy="shared-link" data-done={actions.copied} />
          </span>
        </Field>
      )}
      <form id="shared-page-form" method="post" action={action} class="mt-5">
        <PriceChoices order={order} choices={pagePricesFor(summary)} chosen={chosen} view={view} />
      </form>
      <div class="mt-5 flex flex-wrap items-center gap-2">
        <Button form="shared-page-form" label={current === null ? shared.create : actions.save} />
        {current === null ? null : <Confirm label={actions.delete} hint={shared.deleteHint} action={`${action}/delete`} cancel={actions.cancel} opens="above" />}
      </div>
    </section>
  );
}

function sharePage(c: Ctx, services: Services, order: Order, summary: OrderSummary, { prices, locale, message, note }: Shared) {
  const view = c.get("view");
  const { ui } = view.copy;
  const current = services.sharedPages.of(order.id);
  const box = <SharedPageBox order={order} summary={summary} current={current} link={current && linkTo(current, c, services)} view={view} />;
  const head = <PageHead title={ui.share.title} back={{ href: `/orders/${order.id}`, label: order.name }} />;
  const options = { title: ui.share.title, section: "orders" } as const;
  if (summary.lines.length === 0) {
    return page(
      c,
      options,
      <>
        {head}
        {box}
      </>,
    );
  }
  return page(
    c,
    options,
    <>
      {head}
      <form method="post" action={`/orders/${order.id}/share`} data-share-form class="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Panel>
          <div class="flex flex-col gap-5">
            <PriceChoices order={order} choices={sharedPricesFor(summary)} chosen={prices} view={view} />
            <Field id="locale" label={ui.share.language}>
              <select id="locale" name="locale" class={inputClass}>
                {LOCALES.map((item) => (
                  <option value={item} selected={item === locale}>
                    {LOCALE_NAMES[item]}
                  </option>
                ))}
              </select>
            </Field>
            <noscript>
              <Button label={ui.share.prepare} />
            </noscript>
          </div>
        </Panel>
        <Panel>
          <div id="shared" data-ready={message === null ? undefined : "true"} aria-live="polite" class="flex flex-col gap-4">
            {message === null ? (
              <p class="flex items-center gap-3 text-ink-2">
                <Icon name="loaderCircle" class="spin" />
                {ui.share.preparing}
              </p>
            ) : (
              <>
                <Field id="message" label={ui.share.message}>
                  <textarea id="message" rows={18} class={cx(areaClass, "text-sm")}>
                    {message}
                  </textarea>
                </Field>
                {note ? <p class="text-sm text-ink-2">{note}</p> : null}
                <div class="flex flex-wrap gap-2">
                  <Button type="button" look="primary" icon="share" label={ui.share.send} data-share-text="message" hidden />
                  <Button type="button" icon="copy" label={ui.actions.copy} data-copy="message" data-done={ui.actions.copied} />
                </div>
              </>
            )}
          </div>
        </Panel>
      </form>
      {box}
    </>,
  );
}

export function shareRoutes(app: Hono<Env>, services: Services): void {
  const { orders, carts, sharedPages, clock, timeZone } = services;

  app.get("/orders/:id{[0-9]+}/share", (c) => {
    const order = orders.get(numberParam(c, "id"));
    const summary = orders.summary(order);
    if (summary.lines.length === 0 && sharedPages.of(order.id) === null) return c.redirect(`/orders/${order.id}`, 303);
    return sharePage(c, services, order, summary, { prices: defaultSharedPrices(order, summary), locale: c.get("view").locale, message: null, note: null });
  });

  app.post("/orders/:id{[0-9]+}/share", async (c) => {
    const view = c.get("view");
    const order = orders.get(numberParam(c, "id"));
    const summary = orders.summary(order);
    const form = await c.req.formData();
    const prices = SHARED_PRICES.find((choice) => choice === textOf(form, "prices")) ?? defaultSharedPrices(order, summary);
    const locale = LOCALES.find((item) => item === textOf(form, "locale")) ?? view.locale;
    const cart = await carts.linkFor(order, summary);
    const message = shareMessage(order, summary, { prices, locale, cart, now: clock.now(), timeZone });
    return sharePage(c, services, order, summary, { prices, locale, message, note: noteOn(cart, order, summary, view) });
  });

  app.post("/orders/:id{[0-9]+}/shared-page", async (c) => {
    const order = orders.get(numberParam(c, "id"));
    const form = await c.req.formData();
    const prices = PAGE_PRICES.find((choice) => choice === textOf(form, "prices"));
    return attempt(c, `/orders/${order.id}/share#shared-page`, () => {
      sharedPages.save(order.id, prices ?? defaultPagePrices(order, orders.summary(order)));
      setFlash(c, c.get("view").copy.ui.notices.saved);
    });
  });

  app.post("/orders/:id{[0-9]+}/shared-page/delete", (c) => {
    const order = orders.get(numberParam(c, "id"));
    return attempt(c, `/orders/${order.id}/share#shared-page`, () => {
      sharedPages.remove(order.id);
      setFlash(c, c.get("view").copy.ui.notices.removed);
    });
  });
}
