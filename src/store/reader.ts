import { type Clock } from "../clock.js";
import { StoreError } from "../errors.js";
import type { PageAnswer, PageOptions, StoreClient } from "./client.js";
import type { PagePath, StoreId } from "./regions.js";
import { MIN_INTERVAL_MS, type RoundSchedule } from "./schedule.js";

export class StoreReader {
  readonly #client: StoreClient;
  readonly #schedule: RoundSchedule;
  readonly #clock: Clock;

  constructor(client: StoreClient, schedule: RoundSchedule, clock: Clock) {
    this.#client = client;
    this.#schedule = schedule;
    this.#clock = clock;
  }

  async read(store: StoreId, path: PagePath, options: PageOptions = {}): Promise<PageAnswer> {
    const { buildId, buildReadAt } = this.#schedule.state(store);
    if (buildId === null) return this.#client.readPage(store, await this.#newBuildId(store), path, options);
    try {
      return await this.#client.readPage(store, buildId, path, options);
    } catch (error) {
      const isStale = error instanceof StoreError && error.kind === "stale";
      const isRecent = buildReadAt !== null && this.#clock.now() - buildReadAt < MIN_INTERVAL_MS;
      if (!isStale || isRecent) throw error;
      const current = await this.#newBuildId(store);
      if (current === buildId) throw error;
      return this.#client.readPage(store, current, path, options);
    }
  }

  async #newBuildId(store: StoreId): Promise<string> {
    const buildId = await this.#client.readBuildId(store);
    this.#schedule.saveBuildId(store, buildId);
    return buildId;
  }
}
