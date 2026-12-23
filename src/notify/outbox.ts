import { HOUR, MINUTE, type Clock } from "../clock.js";
import type { Database } from "../db/database.js";
import type { Logger } from "../log.js";
import type { Destinations } from "./destinations.js";
import { FAILURE_KINDS, type Failure, type Notification } from "./message.js";
import type { QuietHours } from "./quiet.js";

const LONGEST_WAIT_MS = HOUR;

export interface OutboxOptions {
  db: Database;
  destinations: Destinations;
  quiet: QuietHours;
  clock: Clock;
  log: Logger;
}

export interface Waiting {
  destinationId: number;
  messages: number;
  attempts: number;
  failure: Failure | null;
}

interface Message extends Notification {
  id: number;
  attempts: number;
}

export class Outbox {
  readonly #options: OutboxOptions;
  readonly #delivering = new Map<number, Promise<void>>();

  constructor(options: OutboxOptions) {
    this.#options = options;
  }

  add(destinationIds: readonly number[], { title, body, path }: Notification): void {
    const now = this.#options.clock.now();
    const insert = this.#options.db.prepare("INSERT INTO outbox (destination_id, title, body, path, created_at, next_at) VALUES (?, ?, ?, ?, ?, ?)");
    for (const destinationId of destinationIds) insert.run(destinationId, title, body, path ?? null, now, now);
  }

  waiting(): Waiting[] {
    return this.#options.db
      .prepare("SELECT destination_id, count(*) AS messages, min(id), attempts, problem, last_error FROM outbox GROUP BY destination_id")
      .all()
      .map((row) => ({
        destinationId: Number(row.destination_id),
        messages: Number(row.messages),
        attempts: Number(row.attempts),
        failure: failureIn(row.problem, row.last_error),
      }));
  }

  async deliver(): Promise<void> {
    await Promise.all(this.waiting().map(({ destinationId }) => this.#deliverTo(destinationId)));
  }

  #deliverTo(destinationId: number): Promise<void> {
    const running = this.#delivering.get(destinationId);
    if (running) return running;
    const delivery = this.#sendAll(destinationId).finally(() => this.#delivering.delete(destinationId));
    this.#delivering.set(destinationId, delivery);
    return delivery;
  }

  async #sendAll(destinationId: number): Promise<void> {
    const { db, destinations, log } = this.#options;
    for (let message = this.#next(destinationId); message !== null; message = this.#next(destinationId)) {
      const result = await destinations.send(destinationId, message);
      if (!result.ok) {
        this.#postpone(message, result);
        log.warn("message not sent", { destinationId, attempts: message.attempts + 1, error: result.error });
        return;
      }
      db.prepare("DELETE FROM outbox WHERE id = ?").run(message.id);
      log.info("message sent", { destinationId });
    }
  }

  #next(destinationId: number): Message | null {
    const { db, clock, quiet } = this.#options;
    if (quiet.end() !== null) return null;
    const row = db.prepare("SELECT * FROM outbox WHERE destination_id = ? ORDER BY id LIMIT 1").get(destinationId);
    if (!row || Number(row.next_at) > clock.now()) return null;
    return { id: Number(row.id), title: String(row.title), body: String(row.body), ...(row.path === null ? {} : { path: String(row.path) }), attempts: Number(row.attempts) };
  }

  #postpone({ id, attempts }: Message, { kind, error }: Failure): void {
    const wait = Math.min(MINUTE * 2 ** attempts, LONGEST_WAIT_MS);
    this.#options.db
      .prepare("UPDATE outbox SET attempts = attempts + 1, next_at = ?, problem = ?, last_error = ? WHERE id = ?")
      .run(this.#options.clock.now() + wait, kind, error, id);
  }
}

function failureIn(problem: unknown, error: unknown): Failure | null {
  const kind = FAILURE_KINDS.find((candidate) => candidate === problem);
  return kind === undefined ? null : { kind, error: String(error) };
}
