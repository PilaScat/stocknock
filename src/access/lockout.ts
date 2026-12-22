import { MINUTE, type Clock } from "../clock.js";

export const LOCK_ATTEMPTS = 5;
export const LOCK_MS = 15 * MINUTE;
const MAX_TRACKED = 1_000;

interface Attempts {
  count: number;
  lastAt: number;
}

export class Lockout {
  readonly #clock: Clock;
  readonly #attempts = new Map<string, Attempts>();

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  tryOnce(address: string): boolean {
    const now = this.#clock.now();
    this.#forget(now);
    const count = this.#attempts.get(address)?.count ?? 0;
    if (count >= LOCK_ATTEMPTS) return false;
    this.#attempts.delete(address);
    this.#attempts.set(address, { count: count + 1, lastAt: now });
    return true;
  }

  succeeded(address: string): void {
    this.#attempts.delete(address);
  }

  #forget(now: number): void {
    for (const [address, { lastAt }] of this.#attempts) {
      if (now - lastAt >= LOCK_MS || now < lastAt) this.#attempts.delete(address);
    }
    for (const address of this.#attempts.keys()) {
      if (this.#attempts.size < MAX_TRACKED) break;
      this.#attempts.delete(address);
    }
  }
}
