import type { Hono } from "hono";
import { html } from "hono/html";
import type { Child } from "hono/jsx";
import { preferredLocale } from "../../i18n/index.js";
import type { Order } from "../../orders/model.js";
import { pricesShown } from "../../orders/share.js";
import type { SharedPage } from "../../orders/shared-pages.js";
import type { Services } from "../../services.js";
import { PageHead } from "../components.js";
import { strangerView, type Ctx, type Env } from "../http.js";
import { Head } from "../layout.js";
import { OrderTable } from "../parts/order-table.js";
import { PortPanel } from "../parts/port.js";
import { Purchases } from "../parts/purchases.js";
import { stateLine } from "../parts/state-line.js";
import { moment, type View } from "../view.js";

const SHARED_PATH = /^\/shared(\/|$)/;

export function isSharedPath(path: string): boolean {
  return SHARED_PATH.test(path);
}

function respond(c: Ctx, view: View, { title, status = 200 }: { title: string; status?: 200 | 404 | 500 }, children: Child): Response | Promise<Response> {
  c.header("cache-control", "no-store");
  c.header("x-robots-tag", "noindex");
  return c.html(
    html`<!doctype html>${(
        <html lang={view.locale}>
          <Head title={title} view={view} />
          <body class="flex min-h-screen flex-col antialiased">
            <header class="border-b bg-card">
              <p class="mx-auto flex h-14 w-full max-w-[1200px] items-center gap-2.5 px-4 text-[17px] font-semibold sm:px-6">
                <img src="/assets/logo.svg" alt="" width="24" height="24" class="size-6" />
                Stocknock
              </p>
            </header>
            <main class="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
            <footer class="mx-auto w-full max-w-[1200px] px-4 py-6 text-sm text-ink-2 sm:px-6">{view.copy.ui.footer.disclaimer}</footer>
          </body>
        </html>
      )}`,
    status,
  );
}

function viewOf(c: Ctx, services: Services): View {
  return strangerView(c, services, preferredLocale(c.req.header("accept-language")));
}

export function sharedProblem(c: Ctx, services: Services, status: 404 | 500): Response | Promise<Response> {
  const view = viewOf(c, services);
  const { errors, shared } = view.copy.ui;
  const title = status === 404 ? errors.notFoundTitle : errors.failureTitle;
  return respond(c, view, { title, status }, <PageHead title={title} lead={status === 404 ? shared.gone : shared.failure} />);
}

function LastRead({ order, services, view }: { order: Order; services: Services; view: View }) {
  const { ui, stores } = view.copy;
  const { lastReadAt } = services.schedule.state(order.store);
  return (
    <p class="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
      <span class="font-medium text-ink">{ui.shared.store(stores[order.store])}</span>
      <span>{lastReadAt === null ? ui.store.neverRead : ui.store.lastRead(moment(view, lastReadAt))}</span>
    </p>
  );
}

function sharedPage(c: Ctx, services: Services, page: SharedPage): Response | Promise<Response> {
  const { orders } = services;
  const view = viewOf(c, services);
  const order = orders.get(page.orderId);
  const summary = orders.summary(order);
  const parts = orders.parts(order.id).map((part) => ({ part, summary: orders.summary(part) }));
  const hasItems = summary.lines.length > 0;
  return respond(
    c,
    view,
    { title: view.copy.ui.shared.title },
    <>
      <PageHead title={order.name} lead={stateLine(order, summary, view)} />
      {order.state === "open" ? <LastRead order={order} services={services} view={view} /> : null}
      {hasItems ? (
        <>
          <PortPanel lines={summary.lines} view={view} />
          <OrderTable order={order} summary={summary} view={view} shared={pricesShown(summary, page.prices)} />
        </>
      ) : null}
      {parts.length > 0 ? <Purchases order={order} summary={summary} parts={parts} view={view} shared={page.prices} /> : null}
    </>,
  );
}

export function sharedRoutes(app: Hono<Env>, services: Services): void {
  app.get("/shared/:token", (c) => {
    const page = services.sharedPages.find(c.req.param("token"));
    return page === null ? sharedProblem(c, services, 404) : sharedPage(c, services, page);
  });
  app.all("/shared", (c) => sharedProblem(c, services, 404));
  app.all("/shared/*", (c) => sharedProblem(c, services, 404));
}
