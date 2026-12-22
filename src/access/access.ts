import { createHash, randomBytes } from "node:crypto";
import { DAY, type Clock } from "../clock.js";
import { transaction, type Database } from "../db/database.js";
import { MAX_PASSWORD, MIN_PASSWORD, hashPassword, passwordMatches } from "./passwords.js";

export const SESSION_MS = 30 * DAY;
const TOKEN_BYTES = 32;

export type AccessErrorCode = "length" | "exists" | "wrong";

export class AccessError extends Error {
  override readonly name = "AccessError";

  constructor(readonly code: AccessErrorCode) {
    super(`Access refused: ${code}`);
  }
}

export class Access {
  readonly #db: Database;
  readonly #clock: Clock;

  constructor(db: Database, clock: Clock) {
    this.#db = db;
    this.#clock = clock;
  }

  hasAdmin(): boolean {
    return this.#admin() !== null;
  }

  userHandle(): Uint8Array<ArrayBuffer> {
    const admin = this.#admin();
    if (admin === null) throw new AccessError("wrong");
    return new Uint8Array(admin.userHandle);
  }

  async create(password: string): Promise<void> {
    requireLength(password);
    const hash = await hashPassword(password);
    if (this.hasAdmin()) throw new AccessError("exists");
    this.#db.prepare("INSERT INTO admin (id, password, user_handle) VALUES (1, ?, ?)").run(hash, randomBytes(TOKEN_BYTES));
  }

  async matches(password: string): Promise<boolean> {
    const admin = this.#admin();
    return admin !== null && password.length <= MAX_PASSWORD && (await passwordMatches(password, admin.password));
  }

  async change(password: string): Promise<void> {
    requireLength(password);
    const hash = await hashPassword(password);
    transaction(this.#db, () => {
      this.#db.prepare("UPDATE admin SET password = ? WHERE id = 1").run(hash);
      this.#db.exec("DELETE FROM sessions");
    });
  }

  openSession(): string {
    const token = randomBytes(TOKEN_BYTES).toString("base64url");
    const now = this.#clock.now();
    this.#db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now);
    this.#db.prepare("INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)").run(hashed(token), now + SESSION_MS);
    return token;
  }

  isOpen(token: string | undefined): boolean {
    if (!token) return false;
    return this.#db.prepare("SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?").get(hashed(token), this.#clock.now()) !== undefined;
  }

  closeSession(token: string | undefined): void {
    if (token) this.#db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(hashed(token));
  }

  #admin(): { password: string; userHandle: Uint8Array } | null {
    const row = this.#db.prepare("SELECT password, user_handle FROM admin WHERE id = 1").get();
    return row ? { password: String(row.password), userHandle: row.user_handle as Uint8Array } : null;
  }
}

function hashed(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function requireLength(password: string): void {
  if (password.length < MIN_PASSWORD || password.length > MAX_PASSWORD) throw new AccessError("length");
}
