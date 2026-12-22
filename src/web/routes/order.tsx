import type { Hono } from "hono";
import type { AlertToggles, Order } from "../../orders/model.js";
import type { Services } from "../../services.js";
import { Button, Check, Confirm, Group, LinkButton, PageHead, Panel, linkClass } from "../components.js";
import { attempt, numberParam, page, setFlash, textsOf, type Ctx, type Env } from "../http.js";
import { OrderFields, readOrderForm } from "../parts/order-fields.js";
import { OrderTable } from "../parts/order-table.js";
import { PortPanel } from "../parts/port.js";
import { StoreLine, reloadDelay } from "../parts/store-line.js";
import { Timeline } from "../parts/timeline.js";
import { date, day, sentence, type View } from "../view.js";
import { download } from "./orders.js";

const ALERT_KINDS = ["ready", "items", "restock", "price"] as const satisfies readonly (keyof AlertToggles)[];

function StateButton({ order, action, label }: { order: Order; action: string; label: string }) {
  return (
    <form method="post" action={`/orders/${order.id}/${action}`}>
      <Button label={label} />
    </form>
  );
}

function headline(order: Order, services: Services, view: View): string {
  const { orders } = view.copy.ui;
  const { lines, available, ready } = services.orders.summary(order);
  if (order.purchase !== null) return sentence(orders.boughtOn(date(view, order.purchase.at)));
  if (lines.length === 0) return orders.noItems;
  if (ready === true) return orders.ready;
  const next = lines.flatMap(({ restockOn }) => restockOn ?? []).sort()[0];
  return [orders.available(available, lines.length), ...(next === undefined ? [] : [orders.nextReturn(day(view, next))])].join(", ");
}

function orderPage(c: Ctx, services: Services, order: Order) {
  const view = c.get("view");
  const { ui } = view.copy;
  const summary = services.orders.summary(order);
  const isOpen = order.state === "open";
  const hasItems = summary.lines.length > 0;
  return page(
    c,
    { title: order.name, section: "orders", reloadAfterMs: isOpen ? reloadDelay([order.store], services) : undefined },
    <>
      <PageHead title={order.name} lead={headline(order, services, view)} back={{ href: isOpen ? "/" : `/?state=${order.state}`, label: ui.nav.orders }}>
          {isOpen ? <LinkButton href={`/orders/${order.id}/edit`} look="quiet" icon="pencil" label={ui.order.edit} class="max-sm:order-last" /> : null}
          {isOpen && hasItems ? <LinkButton href={`/orders/${order.id}/add`} icon="plus" label={ui.order.addItems} /> : null}
          {hasItems ? <LinkButton href={`/orders/${order.id}/share`} look="primary" icon="share" label={ui.order.share} class="max-sm:order-first" /> : null}
      </PageHead>
      {isOpen ? <StoreLine store={order.store} services={services} view={view} back={`/orders/${order.id}`} /> : null}
      {hasItems ? (
        <>
          <PortPanel lines={summary.lines} view={view} />
          <OrderTable order={order} summary={summary} view={view} />
          {isOpen ? <Timeline lines={summary.lines} store={order.store} catalog={services.catalog} view={view} /> : null}
        </>
      ) : (
        <div class="flex flex-col items-center gap-4 rounded-xl border bg-card px-6 py-12 text-center">
          <p class="text-ink-2">{ui.order.emptyHint}</p>
          <LinkButton href={`/orders/${order.id}/add`} look="primary" icon="plus" label={ui.order.addItems} />
        </div>
      )}
      <div class="flex flex-wrap items-center gap-2">
        {isOpen && hasItems ? <StateButton order={order} action="purchase" label={ui.order.buy} /> : null}
        {order.state === "purchased" ? <StateButton order={order} action="archive" label={ui.order.archive} /> : null}
        {isOpen ? null : <StateButton order={order} action="reopen" label={ui.order.reopen} />}
        <LinkButton href={`/orders/${order.id}/export`} look="quiet" icon="download" label={ui.order.export} />
        <Confirm label={ui.order.delete} hint={ui.order.deleteHint} action={`/orders/${order.id}/delete`} cancel={ui.actions.cancel} opens="above" />
      </div>
    </>,
  );
}

function editPage(c: Ctx, services: Services, order: Order) {
  const view = c.get("view");
  const { ui } = view.copy;
  const destinations = services.destinations.list();
  const chosen = new Set(services.orders.destinationIds(order.id));
  return page(
    c,
    { title: ui.form.editTitle, section: "orders" },
    <>
      <PageHead title={ui.form.editTitle} back={{ href: `/orders/${order.id}`, label: order.name }} />
      <Panel class="max-w-[640px]">
        <form method="post" action={`/orders/${order.id}/edit`} class="flex flex-col gap-6">
          <OrderFields values={order} storeIsFixed view={view} />
          <Group legend={ui.form.alerts}>
            {ALERT_KINDS.map((kind) => (
              <Check name="alerts" value={kind} label={ui.form.alertKinds[kind]} checked={order.alerts[kind]} />
            ))}
          </Group>
          <Group legend={ui.form.destinations}>
            {destinations.map(({ id, name }) => (
              <Check name="destinations" value={String(id)} label={name} checked={chosen.has(id)} />
            ))}
            {destinations.length === 0 ? (
              <a href="/settings#destinations" class={linkClass}>
                {ui.form.noDestinations}
              </a>
            ) : null}
          </Group>
          <div>
            <Button look="primary" label={ui.actions.save} />
          </div>
        </form>
      </Panel>
    </>,
  );
}

export function orderRoutes(app: Hono<Env>, services: Services): void {
  const { orders } = services;

  app.get("/orders/:id{[0-9]+}", (c) => orderPage(c, services, orders.get(numberParam(c, "id"))));

  app.get("/orders/:id{[0-9]+}/edit", (c) => {
    const order = orders.get(numberParam(c, "id"));
    return order.state === "open" ? editPage(c, services, order) : c.redirect(`/orders/${order.id}`, 303);
  });

  app.post("/orders/:id{[0-9]+}/edit", async (c) => {
    const { notices, errors } = c.get("view").copy.ui;
    const { id, store } = orders.get(numberParam(c, "id"));
    const form = await c.req.formData();
    const values = readOrderForm(form, store);
    return attempt(c, `/orders/${id}/edit`, () => {
      if (values.vat && values.country === null) {
        setFlash(c, errors.country, "danger");
        return;
      }
      const wanted = new Set(textsOf(form, "alerts"));
      const known = new Set(services.destinations.list().map((destination) => destination.id));
      const destinations = textsOf(form, "destinations").map(Number);
      const alerts = { ready: wanted.has("ready"), items: wanted.has("items"), restock: wanted.has("restock"), price: wanted.has("price") };
      orders.update(id, { ...values, alerts });
      orders.setDestinations(id, destinations.filter((destination) => known.has(destination)));
      if (values.country !== null) services.tax.refresh(store, values.country).catch((error: unknown) => services.log.error("tax rate not read", { error }));
      setFlash(c, notices.saved);
      return `/orders/${id}`;
    });
  });

  const changes = {
    purchase: (id: number) => orders.purchase(id),
    archive: (id: number) => orders.archive(id),
    reopen: (id: number) => orders.reopen(id),
  };
  for (const [action, change] of Object.entries(changes)) {
    app.post(`/orders/:id{[0-9]+}/${action}`, (c) => {
      const id = numberParam(c, "id");
      return attempt(c, `/orders/${id}`, () => void change(id));
    });
  }

  app.post("/orders/:id{[0-9]+}/delete", (c) => {
    const { state } = orders.get(numberParam(c, "id"));
    return attempt(c, "/", () => {
      orders.remove(numberParam(c, "id"));
      setFlash(c, c.get("view").copy.ui.notices.deleted);
      return state === "open" ? "/" : `/?state=${state}`;
    });
  });

  app.get("/orders/:id{[0-9]+}/export", (c) => {
    const order = orders.get(numberParam(c, "id"));
    return download(c, `stocknock-order-${order.id}`, [order]);
  });
}
