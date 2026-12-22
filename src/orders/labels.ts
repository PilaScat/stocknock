import { formatDay, type Copy, type Locale } from "../i18n/index.js";
import { REGIONS, type StoreId } from "../store/regions.js";
import type { Line, Pick } from "./summary.js";

export function pickName({ entry, sku }: Pick): string {
  if (entry === null) return sku;
  return entry.variant === null ? entry.title : `${entry.title}, ${entry.variant}`;
}

export function lineName({ pick }: Line): string {
  return pick.pieces === 1 ? pickName(pick) : `${pick.pieces} × ${pickName(pick)}`;
}

export function statusLabel(line: Line, copy: Copy): string | null {
  const status = line.pick.entry?.status;
  if (line.availability === "available") return status === "Backorder" ? copy.status.backorder : null;
  if (line.availability !== "missing") return { preorder: copy.status.preorder, unlisted: copy.status.unlisted, unknown: copy.status.unknown }[line.availability];
  if (status === "SoldOut") return copy.status.soldOut;
  if (status === "ComingSoon") return copy.status.comingSoon;
  return status === "RegionNotAvailable" ? copy.status.notInRegion : copy.status.unavailable;
}

export function stateLabel(line: Line, copy: Copy, locale: Locale): string | null {
  const status = statusLabel(line, copy);
  return line.restockOn === null ? status : [status, copy.restockOn(formatDay(line.restockOn, locale))].filter(Boolean).join(", ");
}

export function priceBasis(store: StoreId, isGross: boolean, copy: Copy): string {
  if (isGross) return copy.prices.withVat;
  return REGIONS[store].taxCountries.length > 0 ? copy.prices.withoutVat : copy.prices.withoutTaxes;
}
