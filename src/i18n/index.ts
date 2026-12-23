import { en, type Copy } from "./en.js";
import { it } from "./it.js";

export type { Copy };

export const LOCALES = ["en", "it"] as const;
export type Locale = (typeof LOCALES)[number];
export const FALLBACK_LOCALE: Locale = "en";
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", it: "Italiano" };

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

export function formatMoment(at: number, now: number, locale: Locale, timeZone?: string): string {
  const time = new Intl.DateTimeFormat(INTL_LOCALES[locale], { timeZone, hour: "2-digit", minute: "2-digit" }).format(at);
  if (dayOf(at, timeZone) === dayOf(now, timeZone)) return time;
  return `${time}, ${formatShortDay(at, locale, timeZone)}`;
}

export function formatShortDay(at: number, locale: Locale, timeZone?: string): string {
  return new Intl.DateTimeFormat(INTL_LOCALES[locale], { timeZone, day: "numeric", month: "short" }).format(at);
}

export function formatPercent(rate: number, locale: Locale): string {
  return new Intl.NumberFormat(INTL_LOCALES[locale], { style: "percent", maximumFractionDigits: 2 }).format(rate);
}

export function countryName(code: string, locale: Locale): string {
  return new Intl.DisplayNames(INTL_LOCALES[locale], { type: "region" }).of(code) ?? code;
}

export function preferredLocale(acceptLanguage: string | undefined): Locale {
  const wanted = (acceptLanguage ?? "").split(",").map((part) => part.trim().slice(0, 2).toLowerCase());
  return wanted.flatMap((code) => LOCALES.filter((locale) => locale === code))[0] ?? FALLBACK_LOCALE;
}

export function dayOf(at: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

export function timeOf(at: number, timeZone?: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);
}

function dayFormat(locale: Locale, timeZone?: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(INTL_LOCALES[locale], { timeZone, day: "numeric", month: "short", year: "numeric" });
}
