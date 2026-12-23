import { randomBytes } from "node:crypto";
import { z } from "zod";
import { MINUTE } from "./clock.js";
import { transaction, type Database } from "./db/database.js";
import { FALLBACK_LOCALE, LOCALES, preferredLocale, type Locale } from "./i18n/index.js";
import { REGIONS, type StoreId } from "./store/regions.js";
import { DEFAULT_INTERVAL_MS, MIN_INTERVAL_MS } from "./store/schedule.js";

export const MAX_INTERVAL_MINUTES = 24 * 60;
export const DEFAULT_STORE_ALERT_HOURS = 3;
export const MAX_STORE_ALERT_HOURS = 7 * 24;
export const AUTOMATIC = "automatic";
export const LANGUAGE_CHOICES = [AUTOMATIC, ...LOCALES] as const;

const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const optionalTime = z.literal("").or(timeOfDay);

const SITE = /^https?:\/\/[^\s/?#@\\]+$/i;
const siteAddress = z
  .string()
  .trim()
  .transform((text) => text.replace(/\/+$/, ""))
  .refine((text) => text === "" || (SITE.test(text) && URL.canParse(text)));

const settingsSchema = z.object({
  language: z.enum(LANGUAGE_CHOICES).catch(AUTOMATIC),
  intervalMinutes: z.coerce
    .number()
    .int()
    .min(MIN_INTERVAL_MS / MINUTE)
    .max(MAX_INTERVAL_MINUTES)
    .catch(DEFAULT_INTERVAL_MS / MINUTE),
  storeAlert: z.stringbool().catch(false),
  storeAlertHours: z.coerce.number().int().min(1).max(MAX_STORE_ALERT_HOURS).catch(DEFAULT_STORE_ALERT_HOURS),
  quietHours: z.stringbool().catch(false),
  quietFrom: timeOfDay.catch("22:00"),
  quietTo: timeOfDay.catch("08:00"),
  dailySummary: z.stringbool().catch(false),
  summaryAt: timeOfDay.catch("09:00"),
  summaryAlsoAt: optionalTime.catch(""),
  publicAddress: siteAddress.catch(""),
});

export type SettingsValues = z.infer<typeof settingsSchema>;

export const settingsInput = z
  .object({
    language: z.enum(LANGUAGE_CHOICES),
    intervalMinutes: z.number().int().min(MIN_INTERVAL_MS / MINUTE).max(MAX_INTERVAL_MINUTES),
    storeAlert: z.boolean(),
    storeAlertHours: z.number().int().min(1).max(MAX_STORE_ALERT_HOURS),
    quietHours: z.boolean(),
    quietFrom: timeOfDay,
    quietTo: timeOfDay,
    dailySummary: z.boolean(),
    summaryAt: timeOfDay,
    summaryAlsoAt: optionalTime,
    publicAddress: siteAddress,
  })
  .partial();

export function isSiteAddress(text: string): boolean {
  return siteAddress.safeParse(text).success;
}

export class Settings {
  readonly #db: Database;

  constructor(db: Database) {
    this.#db = db;
  }

  values(): SettingsValues {
    return settingsSchema.parse(Object.fromEntries(this.#db.prepare("SELECT key, value FROM settings").all().map(({ key, value }) => [key, value])));
  }

  save(input: z.input<typeof settingsInput>): void {
    const values = settingsInput.parse(input);
    transaction(this.#db, () => {
      for (const [key, value] of Object.entries(values)) this.remember(key, String(value));
    });
  }

  pageLocale(acceptLanguage: string | undefined): Locale {
    const { language } = this.values();
    return language === AUTOMATIC ? preferredLocale(acceptLanguage) : language;
  }

  alertLocale(): Locale {
    const { language } = this.values();
    if (language !== AUTOMATIC) return language;
    const remembered = this.recall("browserLanguage");
    return LOCALES.find((locale) => locale === remembered) ?? FALLBACK_LOCALE;
  }

  rememberBrowser(acceptLanguage: string | undefined): void {
    this.remember("browserLanguage", preferredLocale(acceptLanguage));
  }

  statusKey(): string {
    return this.recall("statusKey") ?? this.renewStatusKey();
  }

  renewStatusKey(): string {
    const key = randomBytes(24).toString("base64url");
    this.remember("statusKey", key);
    return key;
  }

  lastCountry(): string | null {
    const country = this.recall("lastCountry");
    return country !== null && REGIONS.eu.taxCountries.includes(country) ? country : null;
  }

  rememberCountry(store: StoreId, country: string | null): void {
    if (store === "eu" && country !== null) this.remember("lastCountry", country);
  }

  recall(key: string): string | null {
    const row = this.#db.prepare("SELECT value FROM settings WHERE key = ?").get(key);
    return row ? String(row.value) : null;
  }

  remember(key: string, value: string): void {
    this.#db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)").run(key, value);
  }
}
