import { DAY, HOUR, type Clock } from "../clock.js";
import type { Database } from "../db/database.js";
import { StoreError } from "../errors.js";
import { parseTaxRate } from "./pages.js";
import type { StoreReader } from "./reader.js";
import { REGIONS, type StoreId } from "./regions.js";
import type { RoundSchedule } from "./schedule.js";

const TAX_PAGE = "category/all-cloud-gateways";

export interface TaxRatesOptions {
  db: Database;
  reader: StoreReader;
  schedule: RoundSchedule;
  clock: Clock;
}

export class TaxRates {
  readonly #options: TaxRatesOptions;
  readonly #askedAt = new Map<string, number>();

  constructor(options: TaxRatesOptions) {
    this.#options = options;
  }

  cached(store: StoreId, country: string): number | null {
    return this.#row(store, country)?.rate ?? null;
  }

  async refresh(store: StoreId, country: string): Promise<number | null> {
    if (!REGIONS[store].taxCountries.includes(country)) return null;
    const known = this.#row(store, country);
    const now = this.#options.clock.now();
    if (known && now - known.readAt < DAY) return known.rate;
    const askedAt = this.#askedAt.get(`${store} ${country}`) ?? -Infinity;
    if (this.#options.schedule.isRefusing(store) || now - askedAt < HOUR) return known?.rate ?? null;
    this.#askedAt.set(`${store} ${country}`, now);
    try {
      const answer = await this.#options.reader.read(store, TAX_PAGE, { country });
      if (answer.kind !== "fresh") return known?.rate ?? null;
      const rate = parseTaxRate(answer.body, country);
      this.#options.db
        .prepare("INSERT OR REPLACE INTO tax_rates (store, country, rate, read_at) VALUES (?, ?, ?, ?)")
        .run(store, country, rate, this.#options.clock.now());
      return rate;
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      if (error.kind === "refused") this.#options.schedule.refused(store, error.message, error.retryAfterMs);
      return known?.rate ?? null;
    }
  }

  #row(store: StoreId, country: string): { rate: number; readAt: number } | null {
    const row = this.#options.db.prepare("SELECT rate, read_at FROM tax_rates WHERE store = ? AND country = ?").get(store, country);
    return row ? { rate: Number(row.rate), readAt: Number(row.read_at) } : null;
  }
}
