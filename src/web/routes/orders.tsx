import type { Hono } from "hono";
import { ORDER_STATES, type Order, type OrderState } from "../../orders/model.js";
import type { OrderSummary } from "../../orders/summary.js";
import { exportOrders, importOrders } from "../../orders/transfer.js";
import type { Services } from "../../services.js";
import { isStoreId, type StoreId } from "../../store/regions.js";
import { Button, Field, LinkButton, PageHead, Panel } from "../components.js";
import { attempt, background, page, problemText, setFlash, textOf, type Ctx, type Env } from "../http.js";
import { OrderFields, readOrderForm, type OrderFormValues } from "../parts/order-fields.js";
import { PortRow } from "../parts/port.js";
import { StoreLine, reloadDelay } from "../parts/store-line.js";
import { cx, date, day, moment, money, sentence, type View } from "../view.js";

const EMPTY_FORM: OrderFormValues = { name: "", store: "eu", vat: true, country: null };
const BACK_PAGE = /^\/(orders\/\d+(\/add)?)?$/;

function stateLine(order: Order, { ready, available, lines }: OrderSummary, view: View): string {
  const { orders } = view.copy.ui;
  if (lines.length === 0) return orders.noItems;
  if (order.purchase !== null) return sentence(orders.boughtOn(date(view, order.purchase.at)));
  if (ready === true) return orders.ready;
  const next = lines.flatMap(({ restockOn }) => restockOn ?? []).sort()[0];
  return [orders.available(available, lines.length), ...(next === undefined ? [] : [orders.nextReturn(day(view, next))])].join(", ");
}

function RackRow({ order, summary, view }: { order: Order; summary: OrderSummary; view: View }) {
  const { totals, currency, ready } = summary;
  return (
    <li class="border-t first:border-t-0">
      <a href={`/orders/${order.id}`} class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-4 px-4 py-4 transition-colors hover:bg-raised sm:px-6 lg:grid-cols-[328px_minmax(0,1fr)_120px]">
        <span class="min-w-0">
          <span class="block text-[17px] font-medium break-words">{order.name}</span>
          <span class={cx("block text-sm", ready === true && order.state === "open" ? "text-accent" : "text-ink-2")}>{stateLine(order, summary, view)}</span>
          <span class="block text-sm text-ink-2">{view.copy.stores[order.store]}</span>
        </span>
        <span class="max-lg:order-3 max-lg:col-span-2">
          {summary.lines.length > 0 ? <PortRow lines={summary.lines} /> : null}
        </span>
        <span class="text-right font-mono text-[15px] whitespace-nowrap tabular-nums max-lg:self-start">
          {summary.lines.length > 0 ? money(view, totals.gross ?? totals.net, currency) : null}
        </span>
      </a>
    </li>
  );
}

function ordersPage(c: Ctx, services: Services, state: OrderState) {
  const view = c.get("view");
  const { ui } = view.copy;
  const orders = services.orders.list(state);
  const stores = [...new Set(services.orders.list("open").map(({ store }) => store))];
  const isOpenList = state === "open";
  return page(
    c,
    { title: ui.orders.title, section: "orders", reloadAfterMs: isOpenList ? reloadDelay(stores, services) : undefined },
    <>
      <PageHead title={ui.orders.title}>
        <LinkButton href="/orders/new" look="primary" icon="plus" label={ui.orders.create} />
      </PageHead>
      <nav aria-label={ui.orders.title} class="-mb-2 flex gap-6 text-sm font-medium">
        {ORDER_STATES.map((item) => (
          <a
            href={item === "open" ? "/" : `/?state=${item}`}
            aria-current={item === state ? "page" : undefined}
            class={cx("border-b-2 py-1", item === state ? "border-accent text-ink" : "border-transparent text-ink-2 hover:text-ink")}
          >
            {ui.orders.states[item]}
          </a>
        ))}
      </nav>
      {orders.length === 0 ? (
        <p class="rounded-xl border bg-card px-6 py-12 text-center text-ink-2">{ui.orders.empty[state]}</p>
      ) : (
        <ul class="overflow-hidden rounded-xl border bg-card">
          {orders.map((order) => (
            <RackRow order={order} summary={services.orders.summary(order)} view={view} />
          ))}
        </ul>
      )}
      {isOpenList && orders.length > 0 ? (
        <div class="flex flex-col gap-2">
          {stores.map((store) => (
            <StoreLine store={store} services={services} view={view} back="/" />
          ))}
        </div>
      ) : null}
    </>,
  );
}

function newOrderPage(c: Ctx, values: OrderFormValues, problem: string | null) {
  const view = c.get("view");
  const { ui } = view.copy;
  return page(
    c,
    { title: ui.form.newTitle, section: "orders", status: problem ? 400 : 200, flash: problem ? { tone: "danger", text: problem } : null },
    <>
      <PageHead title={ui.form.newTitle} back={{ href: "/", label: ui.nav.orders }} />
      <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,560px)_minmax(0,1fr)]">
        <Panel>
          <form method="post" action="/orders/new" class="flex flex-col gap-5">
            <OrderFields values={values} storeIsFixed={false} view={view} />
            <div>
              <Button look="primary" label={ui.form.create} />
            </div>
          </form>
        </Panel>
        <Panel title={ui.form.import}>
          <ImportForm view={view} back="/orders/new" />
        </Panel>
      </div>
    </>,
  );
}

export function ImportForm({ view, back }: { view: View; back: string }) {
  const { form } = view.copy.ui;
  return (
    <form method="post" action="/orders/import" enctype="multipart/form-data" class="flex w-full flex-col items-start gap-4">
      <input type="hidden" name="back" value={back} />
      <Field id="file" label={form.importHint} class="w-full">
        <input
          id="file"
          name="file"
          type="file"
          accept="application/json,.json"
          required
          class="w-full text-sm text-ink-2 file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-edge file:bg-card file:px-3 file:text-sm file:font-medium file:text-ink"
        />
      </Field>
      <Button icon="upload" label={form.importAction} />
    </form>
  );
}

function readStoreInBackground(services: Services, store: StoreId, country: string | null): void {
  const isFirstRead = services.schedule.state(store).catalogReadAt === null;
  if (isFirstRead) background(services, services.watcher.check(store, "manual"));
  else if (country !== null) background(services, services.tax.refresh(store, country));
}

export function download(c: Ctx, name: string, orders: readonly Order[]): Response {
  c.header("cache-control", "no-store");
  c.header("content-disposition", `attachment; filename="${name}.json"`);
  return c.body(`${JSON.stringify(exportOrders(orders), null, 2)}\n`, 200, { "content-type": "application/json" });
}

export function backPage(form: FormData): string {
  const back = textOf(form, "back");
  return BACK_PAGE.test(back) || back === "/orders/new" || back === "/settings" ? back : "/";
}

export function ordersRoutes(app: Hono<Env>, services: Services): void {
  app.get("/", (c) => ordersPage(c, services, ORDER_STATES.find((state) => state === c.req.query("state")) ?? "open"));

  app.get("/orders/new", (c) => newOrderPage(c, EMPTY_FORM, null));

  app.post("/orders/new", async (c) => {
    const { ui } = c.get("view").copy;
    const form = await c.req.formData();
    const wanted = textOf(form, "store");
    const store = isStoreId(wanted) ? wanted : EMPTY_FORM.store;
    const values = { store, ...readOrderForm(form, store) };
    if (values.vat && values.country === null) return newOrderPage(c, values, ui.errors.country);
    try {
      const order = services.orders.create(values);
      readStoreInBackground(services, store, order.country);
      return c.redirect(`/orders/${order.id}/add`, 303);
    } catch (error) {
      const problem = problemText(error, c.get("view").copy);
      if (problem === null) throw error;
      return newOrderPage(c, values, problem);
    }
  });

  app.post("/orders/import", async (c) => {
    const { notices, errors } = c.get("view").copy.ui;
    const form = await c.req.formData();
    const file = form.get("file");
    return attempt(c, backPage(form), async () => {
      if (typeof file !== "object" || file === null) {
        setFlash(c, errors.notJson, "danger");
        return;
      }
      const { orders, unknownSkus } = importOrders(services.db, services.orders, services.catalog, await file.text());
      const open = orders.filter(({ state }) => state === "open");
      for (const { store, country } of open) readStoreInBackground(services, store, country);
      const isRead = open.every(({ store }) => services.schedule.state(store).catalogReadAt !== null);
      setFlash(c, isRead && unknownSkus.length > 0 ? notices.unknownSkus(unknownSkus.join(", ")) : notices.imported);
      const [only, ...others] = orders;
      return only && others.length === 0 ? `/orders/${only.id}` : "/";
    });
  });

  app.get("/export", (c) => download(c, "stocknock-orders", services.orders.list()));

  app.post("/stores/:store/check", async (c) => {
    const store = c.req.param("store");
    const form = await c.req.formData();
    if (!isStoreId(store)) return c.notFound();
    const view = c.get("view");
    const { notices } = view.copy.ui;
    const at = services.schedule.nextAt(store, "manual");
    const isWaiting = !services.watcher.isChecking(store) && services.clock.now() < at;
    if (isWaiting) setFlash(c, notices.waiting(moment(view, at)));
    else {
      background(services, services.watcher.check(store, "manual"));
      setFlash(c, notices.checking);
    }
    return c.redirect(backPage(form), 303);
  });
}
