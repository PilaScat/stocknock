import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { iconSet, type IconName } from "./icon-set.js";
import { cx } from "./view.js";

export function Icon({ name, class: extra }: { name: IconName; class?: string }) {
  return (
    <svg class={cx("size-4 shrink-0", extra)} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      {raw(iconSet[name])}
    </svg>
  );
}

const BUTTON = "inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-[background-color,color,transform] active:scale-[0.98]";
const LOOKS = {
  primary: "px-4 bg-accent text-on-accent hover:bg-accent-hover",
  secondary: "px-4 border border-edge bg-card text-ink hover:bg-raised",
  quiet: "px-2 text-ink-2 hover:bg-raised hover:text-ink",
  danger: "px-4 border border-danger text-danger hover:bg-raised",
} as const;

type Look = keyof typeof LOOKS;

export const buttonClass = (look: Look): string => cx(BUTTON, LOOKS[look]);

export interface ButtonProps {
  label: string;
  look?: Look;
  icon?: IconName;
  [attribute: string]: unknown;
}

export function Button({ label, look = "secondary", icon, class: extra, type = "submit", ...rest }: ButtonProps) {
  return (
    <button type={type as "submit"} class={cx(buttonClass(look), extra as string)} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      <span data-label>{label}</span>
    </button>
  );
}

export function LinkButton({ label, look = "secondary", icon, href, class: extra, ...rest }: ButtonProps & { href: string }) {
  return (
    <a href={href} class={cx(buttonClass(look), extra as string)} {...rest}>
      {icon ? <Icon name={icon} /> : null}
      {label}
    </a>
  );
}

export const boxClass = "h-10 min-w-0 rounded-lg border border-edge bg-card px-3 text-[15px] text-ink placeholder:text-ink-3";
export const inputClass = `${boxClass} w-full`;
export const areaClass = "w-full rounded-lg border border-edge bg-card px-3 py-2 text-[15px] text-ink placeholder:text-ink-3";
export const linkClass = "text-accent underline-offset-4 hover:underline";

export function Field({ label, id, hint, children, class: extra }: { label: string; id: string; hint?: string; children: Child; class?: string }) {
  return (
    <div class={cx("flex min-w-0 flex-col gap-1", extra)}>
      <label for={id} class="text-sm font-medium">
        {label}
      </label>
      {children}
      {hint ? <p class="text-sm text-ink-2">{hint}</p> : null}
    </div>
  );
}

export function Check({ name, label, checked, value = "1", type = "checkbox", ...rest }: { name: string; label: string; checked: boolean; value?: string; type?: "checkbox" | "radio"; [attribute: string]: unknown }) {
  return (
    <label class="flex min-h-8 cursor-pointer items-center gap-3">
      <input type={type} name={name} value={value} checked={checked} class="size-4 shrink-0 accent-accent" {...rest} />
      <span>{label}</span>
    </label>
  );
}

export function Group({ legend, children }: { legend: string; children: Child }) {
  return (
    <fieldset class="flex min-w-0 flex-col gap-1">
      <legend class="mb-1 text-sm font-medium">{legend}</legend>
      {children}
    </fieldset>
  );
}

export function Panel({ title, id, children, class: extra }: { title?: string; id?: string; children: Child; class?: string }) {
  return (
    <section id={id} class={cx("rounded-xl border bg-card p-5 sm:p-6", extra)}>
      {title ? <h2 class="text-lg font-medium">{title}</h2> : null}
      <div class={title ? "mt-5" : undefined}>{children}</div>
    </section>
  );
}

export function Notice({ text, tone = "info", link }: { text: string; tone?: "info" | "danger"; link?: { href: string; label: string } }) {
  return (
    <p role={tone === "danger" ? "alert" : "status"} class={cx("flex items-start gap-3 rounded-lg border bg-raised px-4 py-3 text-sm", tone === "danger" ? "border-danger text-danger" : "text-ink")}>
      <Icon name={tone === "danger" ? "circleAlert" : "info"} class="mt-0.5" />
      <span class="flex min-w-0 flex-1 flex-wrap justify-between gap-x-6 gap-y-1">
        <span class="min-w-0 break-words">{text}</span>
        {link ? (
          <a href={link.href} class={linkClass}>
            {link.label}
          </a>
        ) : null}
      </span>
    </p>
  );
}

export function PageHead({ title, lead, back, children }: { title: string; lead?: string; back?: { href: string; label: string }; children?: Child }) {
  return (
    <div class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div class="min-w-0">
        {back ? (
          <a href={back.href} class="mb-2 inline-flex items-center gap-2 text-sm text-ink-2 hover:text-ink">
            <Icon name="arrowLeft" />
            {back.label}
          </a>
        ) : null}
        <h1 class="text-[28px] leading-9 font-medium break-words">{title}</h1>
        {lead ? <p class="mt-1 text-ink-2">{lead}</p> : null}
      </div>
      {children ? <div class="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export interface ConfirmProps {
  label: string;
  hint?: string;
  action: string;
  cancel: string;
  icon?: IconName;
  opens?: "above" | "below";
}

export function Confirm({ label, hint, action, cancel, icon = "trash2", opens = "below" }: ConfirmProps) {
  return (
    <details class="group relative">
      <summary class={cx(BUTTON, LOOKS.quiet, "group-open:bg-raised group-open:text-ink")}>
        <Icon name={icon} />
        {label}
      </summary>
      <div class={cx("z-10 flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-lift max-sm:fixed max-sm:inset-x-4 max-sm:bottom-4 sm:absolute sm:w-72", opens === "above" ? "sm:bottom-full sm:left-0 sm:mb-2" : "sm:right-0 sm:mt-2")}>
        {hint ? <p class="text-sm text-ink-2">{hint}</p> : null}
        <form method="post" action={action} class="flex justify-end gap-2">
          <Button type="button" look="quiet" label={cancel} data-close />
          <Button look="danger" label={label} />
        </form>
      </div>
    </details>
  );
}
