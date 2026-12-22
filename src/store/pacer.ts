import type { Clock } from "../clock.js";

export const MIN_GAP_MS = 2_000;
export const MAX_GAP_MS = 4_000;

export class Pacer {
  readonly #clock: Clock;
  readonly #lanes = new Map<string, { tail: Promise<unknown>; freeAt: number }>();

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  run<T>(lane: string, task: () => Promise<T>): Promise<T> {
    const state = this.#lanes.get(lane) ?? { tail: Promise.resolve(), freeAt: 0 };
    this.#lanes.set(lane, state);
    const turn = state.tail.then(async () => {
      const wait = Math.min(state.freeAt - this.#clock.now(), MAX_GAP_MS);
      if (wait > 0) await this.#clock.sleep(wait);
      try {
        return await task();
      } finally {
        state.freeAt = this.#clock.now() + MIN_GAP_MS + this.#clock.random() * (MAX_GAP_MS - MIN_GAP_MS);
      }
    });
    state.tail = turn.catch(() => undefined);
    return turn;
  }
}
