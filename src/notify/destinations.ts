import { z } from "zod";
import { transaction, type Database } from "../db/database.js";
import { copyFor, type Locale } from "../i18n/index.js";
import { secretsIn, type Notifier } from "./apprise.js";
import type { FailureKind, Notification, SendResult } from "./message.js";
import { pushServiceOf, subscriptionSchema, type Subscription, type WebPush } from "./web-push.js";

export type DestinationKind = "apprise" | "device";
export type DeviceState = "listening" | "gone" | "unknown";

export interface Destination {
  id: number;
  name: string;
  kind: DestinationKind;
  address: string;
}

export const MAX_DESTINATION_NAME = 60;
export const MAX_ADDRESS = 2_000;

const nameSchema = z.string().trim().min(1).max(MAX_DESTINATION_NAME);
const addressSchema = z
  .string()
  .trim()
  .max(MAX_ADDRESS)
  .regex(/^[a-z][a-z0-9+.-]*:\/\/\S+$/i);

export type DestinationErrorCode = "missing" | "name" | "address" | "device" | "known" | "taken" | FailureKind;

export class DestinationError extends Error {
  override readonly name = "DestinationError";

  constructor(
    readonly code: DestinationErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface DestinationsOptions {
  db: Database;
  notifier: Notifier;
  push: WebPush;
}

export class Destinations {
  readonly #options: DestinationsOptions;

  constructor(options: DestinationsOptions) {
    this.#options = options;
  }

  list(): Destination[] {
    return this.#rows().map(({ id, name, kind, address }) => ({ id, name, kind, address: kind === "device" ? serviceName(address) : maskedAddress(address) }));
  }

  secrets(): string[] {
    return this.#rows().flatMap(({ kind, address }) => (kind === "device" ? subscriptionSecrets(parseSubscription(address)) : secretsIn(address)));
  }

  send(id: number, notification: Notification): Promise<SendResult> {
    const { notifier, push } = this.#options;
    const row = this.#rows().find((candidate) => candidate.id === id);
    if (!row) throw new DestinationError("missing", `No destination ${id}`);
    return row.kind === "device" ? push.send(parseSubscription(row.address), notification) : notifier.send(row.address, notification);
  }

  sendTest(id: number, locale: Locale): Promise<SendResult> {
    return this.send(id, copyFor(locale).testMessage);
  }

  async add(input: { name: string; url: string }): Promise<number> {
    const name = nameOf(input.name);
    const url = addressSchema.safeParse(input.url);
    if (!url.success) throw new DestinationError("address", "Not an Apprise address");
    const check = await this.#options.notifier.check(url.data);
    if (!check.ok) throw new DestinationError(check.kind, check.error);
    if (this.#named(name)) throw nameTaken(name);
    return this.#insert(name, "apprise", url.data);
  }

  addDevice(input: { name: string; subscription: string; previous?: string }): number {
    const name = nameOf(input.name);
    const address = this.#newDeviceAddress(input.subscription);
    const same = this.#named(name);
    if (!same) return this.#insert(name, "device", address);
    const isSameDevice = input.previous !== undefined && this.#deviceAt(input.previous)?.id === same.id;
    if (!isSameDevice && !this.#isGone(same.id)) throw nameTaken(name);
    this.#replace(same.id, address);
    return same.id;
  }

  deviceState(endpoint: string): DeviceState {
    const device = this.#deviceAt(endpoint);
    if (!device) return "unknown";
    return this.#isGone(device.id) ? "gone" : "listening";
  }

  renewDevice(input: { endpoint: string; subscription: string }): number {
    const device = this.#deviceAt(input.endpoint);
    if (!device) throw new DestinationError("missing", "No device with this subscription");
    this.#replace(device.id, this.#newDeviceAddress(input.subscription));
    return device.id;
  }

  remove(id: number): void {
    this.#options.db.prepare("DELETE FROM destinations WHERE id = ?").run(id);
  }

  #insert(name: string, kind: DestinationKind, address: string): number {
    return Number(this.#options.db.prepare("INSERT INTO destinations (name, kind, address) VALUES (?, ?, ?)").run(name, kind, address).lastInsertRowid);
  }

  #replace(id: number, address: string): void {
    const { db } = this.#options;
    transaction(db, () => {
      db.prepare("UPDATE destinations SET address = ? WHERE id = ?").run(address, id);
      db.prepare("UPDATE outbox SET next_at = 0, problem = NULL, last_error = NULL WHERE destination_id = ?").run(id);
    });
  }

  #newDeviceAddress(text: string): string {
    const subscription = subscriptionIn(text);
    const known = this.#deviceAt(subscription.endpoint);
    if (known) throw new DestinationError("known", `This device is already ${known.name}`);
    return JSON.stringify(subscription);
  }

  #deviceAt(endpoint: string): Destination | undefined {
    return this.#rows().find((row) => row.kind === "device" && parseSubscription(row.address).endpoint === endpoint);
  }

  #isGone(id: number): boolean {
    return this.#options.db.prepare("SELECT 1 FROM outbox WHERE destination_id = ? AND problem = 'gone'").get(id) !== undefined;
  }

  #named(name: string): Destination | undefined {
    return this.#rows().find((row) => row.name === name);
  }

  #rows(): Destination[] {
    return this.#options.db
      .prepare("SELECT id, name, kind, address FROM destinations ORDER BY id")
      .all()
      .map(({ id, name, kind, address }) => ({ id: Number(id), name: String(name), kind: kind === "device" ? "device" : "apprise", address: String(address) }));
  }
}

function nameOf(text: string): string {
  const name = nameSchema.safeParse(text);
  if (!name.success) throw new DestinationError("name", "The name is missing or too long");
  return name.data;
}

function nameTaken(name: string): DestinationError {
  return new DestinationError("taken", `There is already a destination called ${name}`);
}

function subscriptionIn(text: string): Subscription {
  try {
    return parseSubscription(text);
  } catch {
    throw new DestinationError("device", "Not a push subscription of a known service");
  }
}

function parseSubscription(text: string): Subscription {
  return subscriptionSchema.parse(JSON.parse(text));
}

function subscriptionSecrets({ endpoint, keys }: Subscription): string[] {
  return [endpoint, ...new URL(endpoint).pathname.split("/").slice(-1), keys.p256dh, keys.auth];
}

function serviceName(address: string): string {
  return pushServiceOf(parseSubscription(address).endpoint) ?? "";
}

function maskedAddress(url: string): string {
  return `${url.slice(0, url.indexOf("://"))}://***`;
}
