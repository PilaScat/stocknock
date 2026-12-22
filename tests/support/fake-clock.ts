import type { Clock } from "../../src/clock.js";

export class FakeClock implements Clock {
  time: number;
  randomValue = 0.5;

  constructor(start = Date.parse("2026-12-22T10:00:00Z")) {
    this.time = start;
  }

  now(): number {
    return this.time;
  }

  sleep(ms: number): Promise<void> {
    this.time += ms;
    return Promise.resolve();
  }

  random(): number {
    return this.randomValue;
  }

  advance(ms: number): void {
    this.time += ms;
  }
}
