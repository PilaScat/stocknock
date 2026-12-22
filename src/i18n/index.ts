import { en, type Copy } from "./en.js";
import { it } from "./it.js";

export type { Copy };

export const LOCALES = ["en", "it"] as const;
export type Locale = (typeof LOCALES)[number];
export const FALLBACK_LOCALE: Locale = "en";

const INTL_LOCALES: Record<Locale, string> = { en: "en-GB", it: "it-IT" };
const copies: Record<Locale, Copy> = { en, it };

export function copyFor(locale: Locale): Copy {
  return copies[locale];
}

export function formatMoney(cents: number, currency: string, locale: Locale): string {
  return new Intl.NumberFormat(INTL_LOCALES[locale], { style: "currency", currency, useGrouping: "always" }).format(cents / 100);
}

export function formatDay(day: string, locale: Locale): string {
  return dayFormat(locale, "UTC").format(new Date(`${day}T00:00:00Z`));
}

export function formatDate(at: number, locale: Locale, timeZone?: string): string {
  return dayFormat(locale, timeZone).format(at);
}

export function dayOf(at: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

function dayFormat(locale: Locale, timeZone?: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(INTL_LOCALES[locale], { timeZone, day: "numeric", month: "short", year: "numeric" });
}
