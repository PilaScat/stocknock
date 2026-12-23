import { formatDate, formatDay, formatMoment, formatMoney, type Copy, type Locale } from "../i18n/index.js";

const STARTS_WITH_WORD = /^\p{Lu}\p{Ll}/u;

export interface Flash {
  tone: "info" | "danger";
  text: string;
}

export interface View {
  copy: Copy;
  locale: Locale;
  timeZone: string | undefined;
  now: number;
  nonce: string;
  version: string;
  newerVersion: string | null;
  signedIn: boolean;
  unreached: string[];
  flash: Flash | null;
}

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

export function sentence(...parts: (string | null | undefined)[]): string {
  const [first = "", ...rest] = parts.filter((part) => typeof part === "string" && part !== "") as string[];
  const inner = rest.map((part) => (STARTS_WITH_WORD.test(part) ? part.charAt(0).toLowerCase() + part.slice(1) : part));
  return [first.charAt(0).toUpperCase() + first.slice(1), ...inner].join(", ");
}

export const money = (view: View, cents: number, currency: string): string => formatMoney(cents, currency, view.locale);
export const day = (view: View, isoDay: string): string => formatDay(isoDay, view.locale);
export const date = (view: View, at: number): string => formatDate(at, view.locale, view.timeZone);
export const moment = (view: View, at: number): string => formatMoment(at, view.now, view.locale, view.timeZone);
