import { z } from "zod";
import { DAY, type Clock } from "./clock.js";
import type { Settings } from "./settings.js";

const LATEST_RELEASE = "https://api.github.com/repos/PilaScat/stocknock/releases/latest";
export const RELEASES_PAGE = "https://github.com/PilaScat/stocknock/releases";
const TIMEOUT_MS = 15_000;
const VERSION = /^v?(\d+)\.(\d+)\.(\d+)$/;

const releaseSchema = z.object({ tag_name: z.string().regex(VERSION) });

export interface UpdatesOptions {
  settings: Settings;
  clock: Clock;
  version: string;
  fetch?: typeof fetch;
}

export class Updates {
  readonly #options: UpdatesOptions;

  constructor(options: UpdatesOptions) {
    this.#options = options;
  }

  newer(): string | null {
    const latest = this.#options.settings.recall("latestVersion");
    return latest !== null && isNewer(latest, this.#options.version) ? latest.replace(/^v/, "") : null;
  }

  async refresh(): Promise<void> {
    const { settings, clock, version } = this.#options;
    const checkedAt = Number(settings.recall("versionCheckedAt") ?? 0);
    const now = clock.now();
    if (!VERSION.test(version) || (now - checkedAt < DAY && now >= checkedAt)) return;
    settings.remember("versionCheckedAt", String(now));
    try {
      const doFetch = this.#options.fetch ?? fetch;
      const response = await doFetch(LATEST_RELEASE, {
        headers: { accept: "application/vnd.github+json", "user-agent": `Stocknock/${version}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const release = releaseSchema.safeParse(response.ok ? await response.json() : null);
      if (release.success) settings.remember("latestVersion", release.data.tag_name);
    } catch {
      return;
    }
  }
}

function isNewer(latest: string, current: string): boolean {
  const [next, now] = [latest, current].map((version) => VERSION.exec(version)?.slice(1).map(Number));
  if (!next || !now) return false;
  const index = next.findIndex((part, position) => part !== now[position]);
  return index !== -1 && (next[index] ?? 0) > (now[index] ?? 0);
}
