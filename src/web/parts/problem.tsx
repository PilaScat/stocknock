import { LinkButton } from "../components.js";
import { page, type Ctx } from "../http.js";
import type { View } from "../view.js";

export type ProblemStatus = 403 | 404 | 413 | 500;

export function problemPage(c: Ctx, status: ProblemStatus): Response | Promise<Response> {
  const { ui } = (c.get("view") as View | undefined)?.copy ?? {};
  if (ui === undefined) return c.text(String(status), status);
  const { errors } = ui;
  const title = status === 404 ? errors.notFoundTitle : errors.failureTitle;
  const text = { 403: errors.foreign, 404: errors.notFound, 413: errors.tooBig, 500: errors.failure }[status];
  return page(
    c,
    { title, status },
    <div class="flex flex-col items-start gap-4 py-10">
      <h1 class="text-[28px] leading-9 font-medium">{title}</h1>
      <p class="text-ink-2">{text}</p>
      <LinkButton href="/" label={ui.nav.orders} />
    </div>,
  );
}
