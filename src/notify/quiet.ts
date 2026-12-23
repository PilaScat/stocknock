import type { Clock } from "../clock.js";
import { timeOf } from "../i18n/index.js";
import type { Settings } from "../settings.js";

export interface QuietHoursOptions {
  settings: Settings;
  clock: Clock;
  timeZone?: string;
}

function isWithin(time: string, from: string, to: string): boolean {
  return from < to ? time >= from && time < to : from > to && (time >= from || time < to);
}

export class QuietHours {
  readonly #options: QuietHoursOptions;

  constructor(options: QuietHoursOptions) {
    this.#options = options;
  }

  end(): string | null {
    const { settings, clock, timeZone } = this.#options;
    const { quietHours, quietFrom, quietTo } = settings.values();
    return quietHours && isWithin(timeOf(clock.now(), timeZone), quietFrom, quietTo) ? quietTo : null;
  }
}
