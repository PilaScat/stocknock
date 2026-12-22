export const STORE_STATUSES = [
  "Available",
  "Backorder",
  "SoldOut",
  "ComingSoon",
  "PreOrderRegister",
  "PreOrderUnlock",
  "Unavailable",
  "RegionNotAvailable",
] as const;

export const UNLISTED = "Unlisted";

export function isPurchasable(status: string): boolean {
  return status === "Available" || status === "Backorder";
}

export function isPreorderOpen(status: string): boolean {
  return status === "PreOrderRegister" || status === "PreOrderUnlock";
}
