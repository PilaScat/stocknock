import type { Hono } from "hono";
import { html } from "hono/html";
import type { Child } from "hono/jsx";
import { preferredLocale } from "../../i18n/index.js";
import type { Order } from "../../orders/model.js";
import type { SharedPage } from "../../orders/shared-pages.js";
import type { Services } from "../../services.js";
import { PageHead } from "../components.js";
import { strangerView, type Ctx, type Env } from "../http.js";
import { Head } from "../layout.js";
import { SharedSheet } from "../parts/shared-sheet.js";
import { moment, sentence, type View } from "../view.js";

const SHARED_PATH = /^\/shared(\/|$)/;
const REFRESH_SECONDS = 60;

export function isSharedPath(path: string): boolean {
  return SHARED_PATH.test(path);
}

interface Answer {
  title: string;
  status?: 200 | 404 | 500 | 503;
  isLive?: boolean;
}

function respond(c: Ctx, view: View, { title, status = 200, isLive = false }: Answer, children: Child): Response | Promise<Response> {
  c.header("cache-control", "no-store");
  c.header("x-robots-tag", "noindex");
  return c.html(
    html`<!doctype html>${(
        <html lang={view.locale}>
          <Head title={title} view={view}>
            {isLive ? (
              <>
                <script type="module" src={`/assets/shared.js?v=${view.version}`} />
                <noscript>
                  <meta http-equiv="refresh" content={String(REFRESH_SECONDS)} />
                </noscript>
              </>
            ) : null}
          </Head>
          <body class="mx-auto flex min-h-screen w-full max-w-[928px] flex-col px-4 antialiased sm:px-6">
            <header class="flex items-center gap-2 pt-6 text-sm font-medium text-ink-2 sm:pt-8">
              <img src="/assets/logo.svg" alt="" width="20" height="20" class="size-5" />
              Stocknock
            </header>
            <main data-live={status >= 500 ? undefined : "true"} class="flex flex-1 flex-col gap-6 py-6">
              {children}
            </main>
            <footer class="pt-4 pb-8 text-sm text-ink-2">{view.copy.ui.footer.disclaimer}</footer>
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

function sourceLine(order: Order, services: Services, view: View): string {
  const { ui, stores } = view.copy;
  const { lastReadAt } = services.schedule.state(order.store);
  const lastRead = lastReadAt === null ? ui.store.neverRead : ui.store.lastRead(moment(view, lastReadAt));
  return sentence(ui.shared.store(stores[order.store]), order.state === "open" ? lastRead : null, ui.shared.live);
}

function sharedPage(c: Ctx, services: Services, page: SharedPage): Response | Promise<Response> {
  const { orders } = services;
  const view = viewOf(c, services);
  const order = orders.get(page.orderId);
  const summary = orders.summary(order);
  const parts = orders.parts(order.id).map((part) => ({ part, summary: orders.summary(part) }));
  return respond(
    c,
    view,
    { title: view.copy.ui.shared.title, isLive: true },
    <>
      <PageHead title={order.name} lead={sourceLine(order, services, view)} />
      <SharedSheet order={order} summary={summary} parts={parts} prices={page.prices} cartPath={`/shared/${page.token}/cart`} view={view} />
    </>,
  );
}

async function openCart(c: Ctx, services: Services, { orderId, token }: SharedPage): Promise<Response> {
  const { orders, carts } = services;
  const order = orders.get(orderId);
  const summary = orders.summary(order);
  c.header("cache-control", "no-store");
  c.header("x-robots-tag", "noindex");
  if (order.state !== "open" || summary.available === 0) return c.redirect(`/shared/${token}`, 303);
  const cart = await carts.linkFor(order, summary);
  if (cart !== null) return c.redirect(cart.url, 303);
  const view = viewOf(c, services);
  const { shared } = view.copy.ui;
  return respond(c, view, { title: shared.noCart, status: 503 }, <PageHead title={shared.noCart} lead={shared.noCartHint} back={{ href: `/shared/${token}`, label: order.name }} />);
}

export function sharedRoutes(app: Hono<Env>, services: Services): void {
  app.get("/shared/:token", (c) => {
    const page = services.sharedPages.find(c.req.param("token"));
    return page === null ? sharedProblem(c, services, 404) : sharedPage(c, services, page);
  });
  app.get("/shared/:token/cart", (c) => {
    const page = services.sharedPages.find(c.req.param("token"));
    return page === null ? sharedProblem(c, services, 404) : openCart(c, services, page);
  });
  app.all("/shared", (c) => sharedProblem(c, services, 404));
  app.all("/shared/*", (c) => sharedProblem(c, services, 404));
}
