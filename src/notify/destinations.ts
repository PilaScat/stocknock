import { z } from "zod";
import type { Database } from "../db/database.js";
import { copyFor, type Locale } from "../i18n/index.js";
import { secretsIn, type Notifier, type SendResult } from "./apprise.js";

export interface Destination {
  id: number;
  name: string;
  address: string;
}

export const MAX_DESTINATION_NAME = 60;
export const MAX_ADDRESS = 2_000;

const destinationInput = z.object({
  name: z.string().trim().min(1).max(MAX_DESTINATION_NAME),
  url: z
    .string()
    .trim()
    .max(MAX_ADDRESS)
    .regex(/^[a-z][a-z0-9+.-]*:\/\/\S+$/i, "Not an Apprise address"),
});

export type DestinationErrorCode = "missing" | "name" | "address" | "refused" | "silent" | "taken";

export class DestinationError extends Error {
  override readonly name = "DestinationError";

  constructor(
    readonly code: DestinationErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export class Destinations {
  readonly #db: Database;
  readonly #notifier: Notifier;

  constructor(db: Database, notifier: Notifier) {
    this.#db = db;
    this.#notifier = notifier;
  }

  list(): Destination[] {
    return this.#rows().map(({ id, name, url }) => ({ id, name, address: maskedAddress(url) }));
  }

  secrets(): string[] {
    return this.#rows().flatMap(({ url }) => secretsIn(url));
  }

  url(id: number): string {
    const row = this.#rows().find((candidate) => candidate.id === id);
    if (!row) throw new DestinationError("missing", `No destination ${id}`);
    return row.url;
  }

  async add(input: { name: string; url: string }): Promise<number> {
    const parsed = destinationInput.safeParse(input);
    if (!parsed.success) {
      const [issue] = parsed.error.issues;
      throw new DestinationError(issue?.path[0] === "url" ? "address" : "name", issue?.message ?? "Not valid");
    }
    const { name, url } = parsed.data;
    const check = await this.#notifier.check(url);
    if (!check.ok) throw new DestinationError(check.kind, check.error);
    if (this.#rows().some((row) => row.name === name)) throw new DestinationError("taken", `There is already a destination called ${name}`);
    return Number(this.#db.prepare("INSERT INTO destinations (name, url) VALUES (?, ?)").run(name, url).lastInsertRowid);
  }

  sendTest(id: number, locale: Locale): Promise<SendResult> {
    return this.#notifier.send(this.url(id), copyFor(locale).testMessage);
  }

  remove(id: number): void {
    this.#db.prepare("DELETE FROM destinations WHERE id = ?").run(id);
  }

  #rows(): { id: number; name: string; url: string }[] {
    return this.#db
      .prepare("SELECT id, name, url FROM destinations ORDER BY id")
      .all()
      .map(({ id, name, url }) => ({ id: Number(id), name: String(name), url: String(url) }));
  }
}

function maskedAddress(url: string): string {
  return `${url.slice(0, url.indexOf("://"))}://***`;
}
