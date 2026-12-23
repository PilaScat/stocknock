import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import { RELEASES_PAGE } from "../updates.js";
import { Icon, Notice, linkClass } from "./components.js";
import type { IconName } from "./icon-set.js";
import { cx, type View } from "./view.js";

export type Section = "orders" | "settings" | null;

const THEME_BOOT =
  "(function(){var t='system';try{t=localStorage.getItem('stocknock-theme')||t}catch(e){}" +
  "document.documentElement.classList.toggle('dark',t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))})()";

const DESTINATIONS = "/settings#destinations";

const THEMES: { choice: "light" | "dark" | "system"; icon: IconName }[] = [
  { choice: "light", icon: "sun" },
  { choice: "dark", icon: "moon" },
  { choice: "system", icon: "monitor" },
];

export interface LayoutProps {
  title: string;
  section: Section;
  view: View;
  reloadAfterMs?: number;
  children: Child;
}

function Delivery({ view }: { view: View }) {
  const { delivery, settings } = view.copy.ui;
  const link = { href: DESTINATIONS, label: settings.destinations };
  return (
    <div data-delivery class="contents">
      {view.unreached.length > 0 ? <Notice tone="danger" text={delivery.unreached(view.unreached.join(", "))} link={link} /> : null}
      <div data-device-lost hidden>
        <Notice tone="danger" text={delivery.lost} link={link} />
      </div>
    </div>
  );
}

export function Head({ title, view, children }: { title: string; view: View; children?: Child }) {
  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="color-scheme" content="light dark" />
      <title>{`${title} · Stocknock`}</title>
      <script nonce={view.nonce}>{raw(THEME_BOOT)}</script>
      <link rel="stylesheet" href={`/assets/app.css?v=${view.version}`} />
      <link rel="icon" href="/assets/logo.svg" type="image/svg+xml" />
      <link rel="icon" href="/assets/favicon-32.png" sizes="32x32" type="image/png" />
      <meta name="theme-color" content="#fafafa" media="(prefers-color-scheme: light)" />
      <meta name="theme-color" content="#141415" media="(prefers-color-scheme: dark)" />
      {children}
    </head>
  );
}

export function Layout({ title, section, view, reloadAfterMs, children }: LayoutProps) {
  const { ui } = view.copy;
  return (
    <html lang={view.locale}>
      <Head title={title} view={view}>
        <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <script src={`/assets/app.js?v=${view.version}`} type="module" nonce={view.nonce}></script>
      </Head>
      <body
        class="flex min-h-screen flex-col antialiased"
        data-reload-after={reloadAfterMs === undefined ? undefined : String(Math.round(reloadAfterMs))}
        data-field-missing={ui.field.missing}
        data-field-range={ui.field.range("{min}", "{max}")}
        data-field-whole={ui.field.whole}
      >
        <a href="#content" class="sr-only focus:not-sr-only focus:absolute focus:z-20 focus:m-2 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2">
          {ui.nav.skip}
        </a>
        <header class="border-b bg-card">
          <div class="mx-auto flex h-14 w-full max-w-[1200px] items-center gap-2 px-4 sm:gap-6 sm:px-6">
            <a href="/" class="flex items-center gap-2.5 text-[17px] font-semibold">
              <img src="/assets/logo.svg" alt="" width="24" height="24" class="size-6" />
              <span class={view.signedIn ? "max-sm:sr-only" : undefined}>Stocknock</span>
            </a>
            {view.signedIn ? (
              <nav aria-label={ui.nav.label} class="flex gap-1">
                {(["orders", "settings"] as const).map((item) => (
                  <a
                    href={item === "orders" ? "/" : "/settings"}
                    aria-current={section === item ? "page" : undefined}
                    class={cx("flex h-9 items-center rounded-lg px-3 text-sm font-medium transition-colors", section === item ? "bg-raised text-ink" : "text-ink-2 hover:text-ink")}
                  >
                    {ui.nav[item]}
                  </a>
                ))}
              </nav>
            ) : null}
            <div class="ml-auto flex items-center rounded-lg border p-0.5" role="group" aria-label={ui.theme.label}>
              {THEMES.map(({ choice, icon }) => (
                <button
                  type="button"
                  data-theme-choice={choice}
                  title={ui.theme[choice]}
                  aria-label={ui.theme[choice]}
                  aria-pressed="false"
                  class="flex size-8 items-center justify-center rounded-md text-ink-3 transition-colors hover:text-ink aria-pressed:bg-raised aria-pressed:text-ink"
                >
                  <Icon name={icon} />
                </button>
              ))}
            </div>
          </div>
        </header>
        <main id="content" class="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-6 px-4 py-8 sm:px-6 sm:py-10">
          {view.signedIn ? <Delivery view={view} /> : null}
          {view.flash ? <Notice text={view.flash.text} tone={view.flash.tone} /> : null}
          {children}
        </main>
        <footer class="mx-auto flex w-full max-w-[1200px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-sm text-ink-2 sm:px-6">
          <span>{ui.footer.version(view.version)}</span>
          {view.newerVersion ? (
            <a href={RELEASES_PAGE} target="_blank" rel="noopener noreferrer" class={linkClass}>
              {ui.footer.update(view.newerVersion)}
            </a>
          ) : null}
          <span>{ui.footer.disclaimer}</span>
          {view.signedIn ? (
            <form method="post" action="/logout" class="sm:ml-auto">
              <button type="submit" class="flex h-8 items-center gap-2 hover:text-ink">
                <Icon name="logOut" />
                {ui.footer.signOut}
              </button>
            </form>
          ) : null}
        </footer>
        <div id="tip" role="presentation" hidden class="pointer-events-none fixed top-0 left-0 z-30 max-w-72 rounded-md border bg-card px-3 py-2 text-sm shadow-lift"></div>
      </body>
    </html>
  );
}
