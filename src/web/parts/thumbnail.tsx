import type { CatalogItem } from "../../store/catalog.js";
import { cx } from "../view.js";

export const IMAGE_SERVICE = "https://images.svc.ui.com";
const WIDTH = 128;

export function Thumbnail({ entry, class: extra }: { entry: CatalogItem | null; class?: string }) {
  const query = new URLSearchParams({ u: entry?.imageUrl ?? "", w: String(WIDTH), q: "75" }).toString();
  return (
    <span class={cx("flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-photo", extra)}>
      {entry?.imageUrl ? <img src={`${IMAGE_SERVICE}/?${query}`} alt="" width="40" height="40" loading="lazy" class="size-10 object-contain" /> : null}
    </span>
  );
}
