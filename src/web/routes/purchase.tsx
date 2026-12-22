import type { Hono } from "hono";
import { choiceName } from "../../orders/labels.js";
import type { Order } from "../../orders/model.js";
import type { Line } from "../../orders/summary.js";
import type { Services } from "../../services.js";
import { Button, PageHead, boxClass } from "../components.js";
import { attempt, numberParam, page, setFlash, textOf, type Ctx, type Env } from "../http.js";
import { Port, lineState, portState } from "../parts/port.js";
import { Thumbnail } from "../parts/thumbnail.js";
import { cx, sentence, type View } from "../view.js";

const fieldOf = (itemId: number): string => `item-${itemId}`;

function BoughtRow({ line, quantity, view }: { line: Line; quantity: number; view: View }) {
  const { buy, order } = view.copy.ui;
  const wanted = line.choices[0] ?? line.pick;
  const state = portState(line);
  const field = fieldOf(line.itemId);
  return (
    <li class="grid grid-cols-[24px_48px_minmax(0,1fr)] items-center gap-x-4 gap-y-2 border-t px-4 py-3 first:border-t-0 sm:grid-cols-[24px_48px_minmax(0,1fr)_auto] sm:px-6">
      <Port state={state} />
      <Thumbnail entry={wanted.entry} />
      <label for={field} class="min-w-0">
        <span class="block font-medium break-words">{choiceName(wanted)}</span>
        <span class={cx("block text-sm", state === "on" ? "text-accent" : "text-ink-2")}>
          {sentence(lineState(line, view), line.pick === wanted ? null : choiceName(line.pick), line.optional ? order.optional : null)}
        </span>
      </label>
      <span class="flex items-center gap-3 max-sm:col-start-3">
        <input id={field} name={field} type="number" min={0} max={quantity} step={1} required inputmode="numeric" value={String(state === "on" ? quantity : 0)} class={cx(boxClass, "w-20 tabular-nums")} />
        <span class="min-w-10 text-sm text-ink-2 tabular-nums">{buy.outOf(quantity)}</span>
      </span>
    </li>
  );
}

function purchasePage(c: Ctx, services: Services, order: Order) {
  const view = c.get("view");
  const { buy, order: text } = view.copy.ui;
  const quantities = new Map(order.items.map(({ id, quantity }) => [id, quantity]));
  return page(
    c,
    { title: text.buy, section: "orders" },
    <>
      <PageHead title={text.buy} lead={buy.lead} back={{ href: `/orders/${order.id}`, label: order.name }} />
      <form method="post" action={`/orders/${order.id}/purchase`} class="flex max-w-[800px] flex-col items-start gap-6">
        <ul class="w-full overflow-hidden rounded-xl border bg-card">
          {services.orders.summary(order).lines.map((line) => (
            <BoughtRow line={line} quantity={quantities.get(line.itemId) ?? 0} view={view} />
          ))}
        </ul>
        <Button look="primary" label={text.buy} />
      </form>
    </>,
  );
}

export function purchaseRoutes(app: Hono<Env>, services: Services): void {
  const { orders } = services;

  app.get("/orders/:id{[0-9]+}/purchase", (c) => {
    const order = orders.get(numberParam(c, "id"));
    return order.state === "open" && order.items.length > 0 ? purchasePage(c, services, order) : c.redirect(`/orders/${order.id}`, 303);
  });

  app.post("/orders/:id{[0-9]+}/purchase", async (c) => {
    const { id, items } = orders.get(numberParam(c, "id"));
    const form = await c.req.formData();
    return attempt(c, `/orders/${id}/purchase`, () => {
      const bought = orders.purchase(id, new Map(items.map((item) => [item.id, Number(textOf(form, fieldOf(item.id)))])));
      if (bought.id !== id) setFlash(c, c.get("view").copy.ui.notices.partBought);
      return `/orders/${id}`;
    });
  });
}
