import { formatDay, type Copy, type Locale } from "../i18n/index.js";
import { REGIONS, type StoreId } from "../store/regions.js";
import { UNLISTED, isPreorderOpen, isPurchasable } from "../store/status.js";
import type { Line, PricedChoice } from "./summary.js";

export function choiceName({ entry, sku }: PricedChoice): string {
  if (entry === null) return sku;
  return entry.variant === null ? entry.title : `${entry.title}, ${entry.variant}`;
}

export function countedName(choice: PricedChoice): string {
  return `${choice.pieces} × ${choiceName(choice)}`;
}

export function lineName({ pick }: Line): string {
  return pick.pieces === 1 ? choiceName(pick) : countedName(pick);
}

export function statusLabel({ entry }: PricedChoice, { status }: Copy): string | null {
  if (entry === null) return status.unknown;
  if (isPurchasable(entry.status)) return entry.status === "Backorder" ? status.backorder : null;
  if (isPreorderOpen(entry.status)) return status.preorder;
  const labels: Partial<Record<string, string>> = {
    SoldOut: status.soldOut,
    ComingSoon: status.comingSoon,
    RegionNotAvailable: status.notInRegion,
    [UNLISTED]: status.unlisted,
  };
  return labels[entry.status] ?? status.unavailable;
}

export function stateLabel(choice: PricedChoice, copy: Copy, locale: Locale): string | null {
  const status = statusLabel(choice, copy);
  const { entry } = choice;
  if (entry === null || entry.restockOn === null || isPurchasable(entry.status)) return status;
  return `${status}, ${copy.restockOn(formatDay(entry.restockOn, locale))}`;
}

export function priceBasis(store: StoreId, isGross: boolean, copy: Copy): string {
  if (isGross) return copy.prices.withVat;
  return REGIONS[store].taxCountries.length > 0 ? copy.prices.withoutVat : copy.prices.withoutTaxes;
}
