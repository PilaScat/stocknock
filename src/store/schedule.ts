import { DAY, HOUR, MINUTE, type Clock } from "../clock.js";
import type { Database } from "../db/database.js";
import type { StoreId } from "./regions.js";

export const MIN_INTERVAL_MS = 5 * MINUTE;
export const DEFAULT_INTERVAL_MS = 15 * MINUTE;
export const MAX_BACKOFF_MS = 6 * HOUR;
export const MAX_WAIT_MS = DAY;
const JITTER = 0.1;

export type RoundReason = "timer" | "manual";
export type StoreProblem = "refused" | "unreachable" | "unread";
export type Claim = { granted: true } | { granted: false; at: number };

export interface StoreState {
  buildId: string | null;
  buildReadAt: number | null;
  startedAt: number | null;
  nextAt: number;
  refusals: number;
  lastReadAt: number | null;
  lastError: string | null;
  problem: StoreProblem | null;
  catalogReadAt: number | null;
  failingSince: number | null;
  failedRounds: number;
  toldAt: number | null;
}

interface StateRow {
  build_id: string | null;
  build_read_at: number | null;
  started_at: number | null;
  next_at: number;
  refusals: number;
  last_read_at: number | null;
  last_error: string | null;
  problem: StoreProblem | null;
  catalog_read_at: number | null;
  failing_since: number | null;
  failed_rounds: number;
  told_at: number | null;
}

export function safeInterval(intervalMs: number): number {
  return Number.isFinite(intervalMs) ? Math.max(MIN_INTERVAL_MS, intervalMs) : DEFAULT_INTERVAL_MS;
}

export class RoundSchedule {
  readonly #db: Database;
  readonly #clock: Clock;
  readonly #intervalMs: () => number;

  constructor(db: Database, clock: Clock, intervalMs: () => number) {
    this.#db = db;
    this.#clock = clock;
    this.#intervalMs = intervalMs;
  }

  state(store: StoreId): StoreState {
    this.#db.prepare("INSERT OR IGNORE INTO store_state (store) VALUES (?)").run(store);
    const row = this.#db.prepare("SELECT * FROM store_state WHERE store = ?").get(store) as unknown as StateRow;
    return {
      buildId: row.build_id,
      buildReadAt: row.build_read_at,
      startedAt: row.started_at,
      nextAt: row.next_at,
      refusals: row.refusals,
      lastReadAt: row.last_read_at,
      lastError: row.last_error,
      problem: row.problem,
      catalogReadAt: row.catalog_read_at,
      failingSince: row.failing_since,
      failedRounds: row.failed_rounds,
      toldAt: row.told_at,
    };
  }

  nextAt(store: StoreId, reason: RoundReason): number {
    const { startedAt, nextAt, refusals } = this.#withoutFutureDates(store);
    const floor = startedAt === null ? 0 : startedAt + MIN_INTERVAL_MS;
    return reason === "timer" || refusals > 0 ? Math.max(floor, nextAt) : floor;
  }

  isRefusing(store: StoreId): boolean {
    return this.state(store).refusals > 0 && this.#clock.now() < this.nextAt(store, "timer");
  }

  isCurrent(store: StoreId, seenAt: number): boolean {
    const { startedAt } = this.state(store);
    return startedAt !== null && seenAt >= startedAt && this.#clock.now() < this.nextAt(store, "timer");
  }

  claim(store: StoreId, reason: RoundReason): Claim {
    const now = this.#clock.now();
    const at = this.nextAt(store, reason);
    if (now < at) return { granted: false, at };
    this.#db.prepare("UPDATE store_state SET started_at = ?, next_at = ? WHERE store = ?").run(now, now + this.#jittered(), store);
    return { granted: true };
  }

  succeeded(store: StoreId, { unread, pages }: { unread: string | null; pages: number }): void {
    const lastReadAt = unread === null && pages > 0 ? this.#clock.now() : null;
    this.#db
      .prepare("UPDATE store_state SET refusals = 0, last_error = ?, problem = ?, last_read_at = coalesce(?, last_read_at) WHERE store = ?")
      .run(unread, unread === null ? null : "unread", lastReadAt, store);
  }

  unreachable(store: StoreId, message: string): void {
    this.#db.prepare("UPDATE store_state SET last_error = ?, problem = 'unreachable' WHERE store = ?").run(message, store);
  }

  refused(store: StoreId, message: string, retryAfterMs: number | null): void {
    const refusals = this.state(store).refusals + 1;
    const interval = safeInterval(this.#intervalMs());
    const backoff = Math.min(interval * 2 ** refusals, MAX_BACKOFF_MS);
    const wait = Math.min(Math.max(interval, backoff, retryAfterMs ?? 0), MAX_WAIT_MS);
    this.#db
      .prepare("UPDATE store_state SET refusals = ?, last_error = ?, problem = 'refused', next_at = ? WHERE store = ?")
      .run(refusals, message, this.#clock.now() + wait, store);
  }

  roundFailed(store: StoreId): void {
    this.#db.prepare("UPDATE store_state SET failing_since = coalesce(failing_since, ?), failed_rounds = failed_rounds + 1 WHERE store = ?").run(this.#clock.now(), store);
  }

  roundRead(store: StoreId): void {
    this.#db.prepare("UPDATE store_state SET failing_since = NULL, failed_rounds = 0 WHERE store = ?").run(store);
  }

  told(store: StoreId, at: number | null): void {
    this.#db.prepare("UPDATE store_state SET told_at = ? WHERE store = ?").run(at, store);
  }

  forgetFailures(store: StoreId): void {
    this.#db.prepare("UPDATE store_state SET failing_since = NULL, failed_rounds = 0, told_at = NULL WHERE store = ? AND (failing_since IS NOT NULL OR told_at IS NOT NULL)").run(store);
  }

  saveBuildId(store: StoreId, buildId: string): void {
    this.state(store);
    this.#db.prepare("UPDATE store_state SET build_id = ?, build_read_at = ? WHERE store = ?").run(buildId, this.#clock.now(), store);
  }

  catalogRead(store: StoreId, at: number): void {
    this.#db.prepare("UPDATE store_state SET catalog_read_at = ? WHERE store = ?").run(at, store);
  }

  #jittered(): number {
    const interval = safeInterval(this.#intervalMs());
    return Math.max(MIN_INTERVAL_MS, Math.round(interval * (1 - JITTER + 2 * JITTER * this.#clock.random())));
  }

  #withoutFutureDates(store: StoreId): StoreState {
    const state = this.state(store);
    const now = this.#clock.now();
    const startedAt = state.startedAt === null ? null : Math.min(state.startedAt, now);
    const nextAt = Math.min(state.nextAt, now + MAX_WAIT_MS);
    if (startedAt !== state.startedAt || nextAt !== state.nextAt) {
      this.#db.prepare("UPDATE store_state SET started_at = ?, next_at = ? WHERE store = ?").run(startedAt, nextAt, store);
    }
    return { ...state, startedAt, nextAt };
  }
}
