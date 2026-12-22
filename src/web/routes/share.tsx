import type { Hono } from "hono";
import { LOCALES, LOCALE_NAMES, type Locale } from "../../i18n/index.js";
import type { CartLink } from "../../orders/carts.js";
import type { Order } from "../../orders/model.js";
import { SHARED_PRICES, defaultSharedPrices, shareMessage, sharedPricesFor, type SharedPrices } from "../../orders/share.js";
import type { OrderSummary } from "../../orders/summary.js";
import type { Services } from "../../services.js";
import { REGIONS } from "../../store/regions.js";
import { Button, Check, Field, Group, Icon, PageHead, Panel, areaClass, inputClass } from "../components.js";
import { numberParam, page, textOf, type Ctx, type Env } from "../http.js";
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

function sharePage(c: Ctx, order: Order, summary: OrderSummary, { prices, locale, message, note }: Shared) {
  const view = c.get("view");
  const { ui } = view.copy;
  const hasVat = REGIONS[order.store].taxCountries.length > 0;
  return page(
    c,
    { title: ui.share.title, section: "orders" },
    <>
      <PageHead title={ui.share.title} back={{ href: `/orders/${order.id}`, label: order.name }} />
      <form method="post" action={`/orders/${order.id}/share`} data-share-form class="grid items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <Panel>
          <div class="flex flex-col gap-5">
            <Group legend={ui.share.prices}>
              {sharedPricesFor(summary).map((choice) => (
                <Check type="radio" name="prices" value={choice} label={choice === "net" && !hasVat ? ui.share.withoutTax : ui.share.priceChoices[choice]} checked={choice === prices} />
              ))}
            </Group>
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
    </>,
  );
}

export function shareRoutes(app: Hono<Env>, services: Services): void {
  const { orders, carts, clock, timeZone } = services;

  app.get("/orders/:id{[0-9]+}/share", (c) => {
    const order = orders.get(numberParam(c, "id"));
    const summary = orders.summary(order);
    if (summary.lines.length === 0) return c.redirect(`/orders/${order.id}`, 303);
    return sharePage(c, order, summary, { prices: defaultSharedPrices(order, summary), locale: c.get("view").locale, message: null, note: null });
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
    return sharePage(c, order, summary, { prices, locale, message, note: noteOn(cart, order, summary, view) });
  });
}
