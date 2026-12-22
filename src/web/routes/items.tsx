import type { Hono } from "hono";
import { choiceName } from "../../orders/labels.js";
import { MAX_QUANTITY, type Choice, type Order, type OrderItem } from "../../orders/model.js";
import { OrderError } from "../../orders/orders.js";
import { readPasted, type PastedLine } from "../../orders/paste.js";
import type { Services } from "../../services.js";
import type { CatalogItem } from "../../store/catalog.js";
import { productUrl } from "../../store/regions.js";
import { isPurchasable } from "../../store/status.js";
import { Button, Check, Confirm, Field, Icon, LinkButton, PageHead, Panel, areaClass, boxClass, inputClass } from "../components.js";
import { attempt, numberParam, page, setFlash, textOf, textsOf, type Ctx, type Env } from "../http.js";
import { StoreLine, reloadDelay } from "../parts/store-line.js";
import { Thumbnail } from "../parts/thumbnail.js";
import { cx, money, sentence, type View } from "../view.js";

const MAX_RESULTS = 50;
const quantityLimits = { type: "number", min: 1, max: MAX_QUANTITY, step: 1, inputmode: "numeric", required: true } as const;

function nameOf(entry: CatalogItem): string {
  return choiceName({ sku: entry.sku, pieces: 1, entry });
}

function EntryText({ entry, view, note }: { entry: CatalogItem; view: View; note?: string | null }) {
  const { order } = view.copy.ui;
  const state = isPurchasable(entry.status) ? order.availableState : order.legend.off;
  return (
    <span class="min-w-0 flex-1">
      <span class="block font-medium break-words">{nameOf(entry)}</span>
      <span class="block font-mono text-[13px] break-words text-ink-2">{entry.displaySku}</span>
      <span class="block text-sm text-ink-2">
        {sentence(state, entry.price === null || entry.currency === null ? null : money(view, entry.price + entry.surcharge, entry.currency), note)}
      </span>
    </span>
  );
}

function Results({ order, query, services, view }: { order: Order; query: string; services: Services; view: View }) {
  const { ui } = view.copy;
  const found = services.catalog.search(order.store, query, MAX_RESULTS);
  const present = new Set(order.items.flatMap(({ choices }) => choices.map(({ sku }) => sku)));
  if (query.trim() === "") return <div id="results" aria-live="polite"></div>;
  return (
    <div id="results" aria-live="polite">
      {found.length === 0 ? <p class="py-4 text-ink-2">{ui.add.none(query)}</p> : null}
      <ul class="divide-y">
        {found.map((entry) => (
          <li class="py-3">
            <form method="post" action={`/orders/${order.id}/items`} class="flex items-center gap-3">
              <input type="hidden" name="sku" value={entry.sku} />
              <input type="hidden" name="q" value={query} />
              <Thumbnail entry={entry} />
              <EntryText entry={entry} view={view} note={present.has(entry.sku) ? ui.add.inOrder : null} />
              <input name="quantity" value="1" aria-label={ui.item.quantity} class={cx(boxClass, "w-20 shrink-0 text-right tabular-nums max-sm:w-16 max-sm:px-2")} {...quantityLimits} />
              <Button icon="plus" label={ui.actions.add} class="max-sm:w-10 max-sm:px-0 max-sm:[&>[data-label]]:sr-only" />
            </form>
          </li>
        ))}
      </ul>
      {found.length === MAX_RESULTS ? <p class="pt-4 text-sm text-ink-2">{ui.add.more(MAX_RESULTS)}</p> : null}
    </div>
  );
}

function addPage(c: Ctx, services: Services, order: Order) {
  const view = c.get("view");
  const { ui } = view.copy;
  const query = c.req.query("q") ?? "";
  const isReadable = services.schedule.state(order.store).lastReadAt !== null || services.catalog.search(order.store, "u", 1).length > 0;
  return page(
    c,
    { title: ui.add.title, section: "orders", reloadAfterMs: isReadable ? undefined : reloadDelay([order.store], services) },
    <>
      <PageHead title={ui.add.title} back={{ href: `/orders/${order.id}`, label: order.name }} />
      {isReadable ? (
        <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)]">
          <Panel>
            <form method="get" action={`/orders/${order.id}/add`} role="search" class="flex items-end gap-2">
              <Field id="q" label={ui.add.search} class="flex-1">
                <input id="q" name="q" type="search" value={query} placeholder={ui.add.placeholder} autocomplete="off" autofocus class={inputClass} data-live-search />
              </Field>
              <Button icon="search" label={ui.actions.search} />
            </form>
            <div class="mt-4">
              <Results order={order} query={query} services={services} view={view} />
            </div>
          </Panel>
          <Panel>
            <form method="post" action={`/orders/${order.id}/paste`} class="flex flex-col items-start gap-4">
              <Field id="list" label={ui.add.paste} hint={ui.add.pasteHint} class="w-full">
                <textarea id="list" name="list" rows={8} required spellcheck={false} class={cx(areaClass, "font-mono text-[13px]")}></textarea>
              </Field>
              <Button label={ui.add.read} />
            </form>
          </Panel>
        </div>
      ) : (
        <Panel>
          <StoreLine store={order.store} services={services} view={view} back={`/orders/${order.id}/add`} />
        </Panel>
      )}
    </>,
  );
}

function PastedRow({ line, view }: { line: PastedLine; view: View }) {
  const { ui, stores } = view.copy;
  if (line.kind === "unknown" || line.kind === "otherStore") {
    return (
      <li class="flex items-start gap-3 py-3">
        <span class="flex size-12 shrink-0 items-center justify-center text-danger">
          <Icon name="circleAlert" />
        </span>
        <span class="min-w-0">
          <span class="block font-mono text-[13px] break-all">{line.text}</span>
          <span class="block text-sm text-danger">{line.kind === "unknown" ? ui.add.unknown : ui.add.otherStore(stores[line.store])}</span>
        </span>
      </li>
    );
  }
  return (
    <li class="flex items-center gap-3 py-3">
      <Thumbnail entry={line.kind === "found" ? line.item : (line.items[0] ?? null)} />
      {line.kind === "found" ? (
        <>
          <input type="hidden" name="sku" value={line.item.sku} />
          <EntryText entry={line.item} view={view} />
        </>
      ) : (
        <span class="min-w-0 flex-1">
          <span class="block font-mono text-[13px] break-all">{line.text}</span>
          <select name="sku" required aria-label={ui.add.pick} class={cx(inputClass, "mt-1")}>
            <option value="">{ui.add.pick}</option>
            {line.items.map((entry) => (
              <option value={entry.sku}>{`${nameOf(entry)} (${entry.sku})`}</option>
            ))}
          </select>
        </span>
      )}
      <input name="quantity" value={String(line.quantity)} aria-label={ui.item.quantity} class={cx(boxClass, "w-20 shrink-0 text-right tabular-nums")} {...quantityLimits} />
    </li>
  );
}

function pastedPage(c: Ctx, order: Order, lines: PastedLine[]) {
  const view = c.get("view");
  const { ui } = view.copy;
  const good = lines.filter(({ kind }) => kind === "found" || kind === "choose").length;
  return page(
    c,
    { title: ui.add.listTitle, section: "orders" },
    <>
      <PageHead title={ui.add.listTitle} back={{ href: `/orders/${order.id}/add`, label: ui.add.title }} />
      <Panel class="max-w-[760px]">
        <p class="text-ink-2">{ui.add.found(good)}</p>
        <form method="post" action={`/orders/${order.id}/items`} class="mt-2">
          <ul class="divide-y">
            {lines.map((line) => (
              <PastedRow line={line} view={view} />
            ))}
          </ul>
          {good > 0 ? <Button look="primary" label={ui.add.addAll} class="mt-4" /> : null}
        </form>
      </Panel>
    </>,
  );
}

function ChoiceRow({ choice, index, order, services, view, isOnly }: { choice: Choice; index: number; order: Order; services: Services; view: View; isOnly: boolean }) {
  const { item } = view.copy.ui;
  const entry = services.catalog.find(order.store, choice.sku);
  const small = "w-10 px-0 [&>[data-label]]:sr-only";
  return (
    <li class="flex flex-wrap items-center gap-3 py-3">
      <input type="hidden" name="sku" value={choice.sku} />
      <Thumbnail entry={entry} />
      {entry ? <EntryText entry={entry} view={view} /> : <span class="min-w-0 flex-1 font-mono text-[13px] break-all">{choice.sku}</span>}
      <span class="flex items-center gap-2 max-sm:pl-[60px]">
        <label class="flex items-center gap-2 text-sm text-ink-2">
          {item.pieces}
          <input name="multiplier" value={String(choice.multiplier)} class={cx(boxClass, "w-20 text-right tabular-nums")} {...quantityLimits} />
        </label>
        <Button name="do" value={`up-${index}`} look="quiet" icon="arrowUp" label={item.up} title={item.up} class={small} disabled={index === 0} />
        <Button name="do" value={`drop-${index}`} look="quiet" icon="x" label={item.drop} title={item.drop} class={small} disabled={isOnly} />
      </span>
    </li>
  );
}

function itemPage(c: Ctx, services: Services, order: Order, item: OrderItem) {
  const view = c.get("view");
  const { ui } = view.copy;
  const first = services.catalog.find(order.store, item.choices[0]?.sku ?? "");
  const used = new Set(item.choices.map(({ sku }) => sku));
  const variants = first === null ? [] : services.catalog.ofProduct(order.store, first.productSlug).filter(({ sku }) => !used.has(sku));
  const action = `/orders/${order.id}/items/${item.id}`;
  return page(
    c,
    { title: ui.item.title, section: "orders" },
    <>
      <PageHead title={first ? nameOf(first) : (item.choices[0]?.sku ?? "")} back={{ href: `/orders/${order.id}#item-${item.id}`, label: order.name }}>
        {first ? <LinkButton href={productUrl(order.store, first.productSlug, first.variantSlug)} target="_blank" rel="noopener noreferrer" look="quiet" icon="externalLink" label={ui.item.store} /> : null}
      </PageHead>
      <Panel class="max-w-[760px]">
        <form method="post" action={action} class="flex flex-col gap-6">
          <button type="submit" name="do" value="save" tabindex={-1} aria-hidden="true" class="sr-only"></button>
          <Field id="quantity" label={ui.item.quantity}>
            <input id="quantity" name="quantity" value={String(item.quantity)} class={cx(boxClass, "w-28 tabular-nums")} {...quantityLimits} />
          </Field>
          <Check name="optional" label={ui.item.optional} checked={item.optional} />
          <section>
            <h2 class="text-lg font-medium">{ui.item.accepted}</h2>
            <p class="mt-1 text-sm text-ink-2">{ui.item.acceptedHint}</p>
            <ul class="mt-2 divide-y">
              {item.choices.map((choice, index) => (
                <ChoiceRow choice={choice} index={index} order={order} services={services} view={view} isOnly={item.choices.length === 1} />
              ))}
            </ul>
          </section>
          <section class="flex flex-col gap-4 border-t pt-6">
            <h2 class="text-lg font-medium">{ui.item.accept}</h2>
            <div class="grid items-start gap-4 sm:grid-cols-2">
              {variants.length > 0 ? (
                <Field id="variant" label={ui.item.sameProduct}>
                  <select id="variant" name="variant" class={inputClass}>
                    <option value="">{ui.item.choose}</option>
                    {variants.map((entry) => (
                      <option value={entry.sku}>{entry.variant ? `${entry.variant} (${entry.displaySku})` : entry.displaySku}</option>
                    ))}
                  </select>
                </Field>
              ) : null}
              <Field id="other" label={ui.item.otherSku}>
                <input id="other" name="other" autocomplete="off" spellcheck={false} class={cx(inputClass, "font-mono text-[13px]")} />
              </Field>
            </div>
            <div>
              <Button name="do" value="accept" icon="plus" label={ui.actions.add} />
            </div>
          </section>
          <div class="border-t pt-6">
            <Button name="do" value="save" look="primary" label={ui.actions.save} />
          </div>
        </form>
      </Panel>
      <div class="-mt-2 flex">
        <Confirm label={ui.item.delete} action={`${action}/delete`} cancel={ui.actions.cancel} opens="above" />
      </div>
    </>,
  );
}

function wantedVariant(form: FormData, order: Order, services: Services, view: View): string | { problem: string } {
  const other = textOf(form, "other").trim();
  if (other === "") return textOf(form, "variant") || { problem: view.copy.ui.errors.invalid };
  const [line] = readPasted(services.catalog, order.store, other);
  if (line?.kind === "found") return line.item.sku;
  if (line?.kind === "choose") return { problem: view.copy.ui.errors.ambiguous };
  if (line?.kind === "otherStore") return { problem: view.copy.ui.add.otherStore(view.copy.stores[line.store]) };
  return { problem: `${view.copy.ui.add.unknown}: ${other}` };
}

function moved(choices: Choice[], action: string): Choice[] {
  const [kind, position] = action.split("-");
  const index = Number(position);
  if (kind === "drop") return choices.filter((_, at) => at !== index);
  const chosen = choices[index];
  if (kind !== "up" || chosen === undefined || index === 0) return choices;
  const rest = choices.filter((_, at) => at !== index);
  return [...rest.slice(0, index - 1), chosen, ...rest.slice(index - 1)];
}

export function itemRoutes(app: Hono<Env>, services: Services): void {
  const { orders, catalog } = services;

  const openOrder = (c: Ctx): Order | null => {
    const order = orders.get(numberParam(c, "id"));
    return order.state === "open" ? order : null;
  };
  const itemOf = (order: Order, itemId: number): OrderItem => {
    const item = order.items.find(({ id }) => id === itemId);
    if (!item) throw new OrderError("missing", `No item ${itemId}`);
    return item;
  };

  app.get("/orders/:id{[0-9]+}/add", (c) => {
    const order = openOrder(c);
    return order ? addPage(c, services, order) : c.redirect(`/orders/${numberParam(c, "id")}`, 303);
  });

  app.post("/orders/:id{[0-9]+}/paste", async (c) => {
    const order = openOrder(c);
    const list = textOf(await c.req.formData(), "list");
    return order ? pastedPage(c, order, readPasted(catalog, order.store, list)) : c.redirect(`/orders/${numberParam(c, "id")}`, 303);
  });

  app.post("/orders/:id{[0-9]+}/items", async (c) => {
    const { add } = c.get("view").copy.ui;
    const id = numberParam(c, "id");
    const form = await c.req.formData();
    const query = form.has("q") ? textOf(form, "q") : null;
    const quantities = textsOf(form, "quantity").map(Number);
    const wanted = textsOf(form, "sku").map((sku, index) => ({ quantity: quantities[index], choices: [{ sku }] }));
    const back = query === null ? `/orders/${id}` : `/orders/${id}/add?${new URLSearchParams({ q: query }).toString()}`;
    return attempt(c, back, () => {
      orders.addItems(id, wanted);
      const [only] = wanted.flatMap(({ choices }) => catalog.find(orders.get(id).store, choices[0]?.sku ?? "") ?? []);
      if (query !== null && only) setFlash(c, add.added(nameOf(only)));
    });
  });

  app.get("/orders/:id{[0-9]+}/items/:item{[0-9]+}", (c) => {
    const order = openOrder(c);
    return order ? itemPage(c, services, order, itemOf(order, numberParam(c, "item"))) : c.redirect(`/orders/${numberParam(c, "id")}`, 303);
  });

  app.post("/orders/:id{[0-9]+}/items/:item{[0-9]+}", async (c) => {
    const view = c.get("view");
    const [id, itemId] = [numberParam(c, "id"), numberParam(c, "item")];
    const form = await c.req.formData();
    const action = textOf(form, "do") || "save";
    const multipliers = textsOf(form, "multiplier").map(Number);
    const sent = textsOf(form, "sku").map((sku, index): Choice => ({ sku, multiplier: multipliers[index] ?? 1 }));
    const here = `/orders/${id}/items/${itemId}`;
    return attempt(c, here, () => {
      const added = action === "accept" ? wantedVariant(form, orders.get(id), services, view) : null;
      if (added !== null && typeof added !== "string") {
        setFlash(c, added.problem, "danger");
        return;
      }
      const isNew = added !== null && !sent.some(({ sku }) => sku === added);
      const choices = isNew ? [...sent, { sku: added, multiplier: 1 }] : moved(sent, action);
      orders.updateItem(id, itemId, { quantity: Number(textOf(form, "quantity")), optional: form.has("optional"), choices });
      if (action !== "save") return;
      setFlash(c, view.copy.ui.notices.saved);
      return `/orders/${id}`;
    });
  });

  app.post("/orders/:id{[0-9]+}/items/:item{[0-9]+}/delete", (c) => {
    const id = numberParam(c, "id");
    return attempt(c, `/orders/${id}`, () => {
      orders.removeItem(id, numberParam(c, "item"));
      setFlash(c, c.get("view").copy.ui.notices.itemDeleted);
    });
  });
}

