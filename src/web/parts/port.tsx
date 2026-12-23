import type { Child } from "hono/jsx";
import type { Line } from "../../orders/summary.js";
import { lineName, stateLabel } from "../../orders/labels.js";
import { cx, sentence, type View } from "../view.js";

export type PortState = "on" | "dashed" | "off" | "cut";

const PINS = [10.5, 13.25, 16, 18.75, 21.5].map((x) => `M${x} 4.5v5`).join("");

export function portState({ availability, restockOn }: Line): PortState {
  if (availability === "available") return "on";
  if (availability === "unlisted" || availability === "unknown") return "cut";
  return availability === "preorder" || restockOn !== null ? "dashed" : "off";
}

export function Port({ state, class: extra }: { state: PortState; class?: string }) {
  return (
    <svg viewBox="0 0 32 26" class={cx("h-5 w-6 shrink-0", `port-${state}`, extra)} fill="none" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
      <path class="port-socket" d="M4 2.5h24v15.5h-6v5H10v-5H4z" />
      {state === "cut" ? <path class="port-pins" d="M4 23 28 2.5" /> : <path class="port-pins" d={PINS} />}
    </svg>
  );
}

export function lineState(line: Line, view: View): string {
  return sentence(stateLabel(line.pick, view.copy, view.locale) ?? view.copy.ui.order.availableState);
}

export function PortRow({ lines }: { lines: readonly Line[] }) {
  return (
    <span class="flex min-h-14 flex-wrap items-center gap-x-1.5 gap-y-2 rounded-lg border bg-plate px-4 py-2.5" aria-hidden="true">
      {lines.map((line, index) => (
        <span class="flex flex-col items-center gap-0.5">
          <span class="font-mono text-[11px] leading-3 text-ink-2">{index + 1}</span>
          <Port state={portState(line)} />
        </span>
      ))}
    </span>
  );
}

export function Plate({ children }: { children: Child }) {
  return (
    <div class="relative rounded-xl border bg-plate px-6 py-6 sm:px-10">
      {["left-2.5 top-2.5", "right-2.5 top-2.5", "left-2.5 bottom-2.5", "right-2.5 bottom-2.5"].map((corner) => (
        <span class={cx("absolute size-2 rounded-full border border-edge", corner)} aria-hidden="true" />
      ))}
      {children}
    </div>
  );
}

export function PortPanel({ lines, view }: { lines: readonly Line[]; view: View }) {
  const present = new Set(lines.map(portState));
  const { legend, port } = view.copy.ui.order;
  return (
    <Plate>
      <ul class="flex flex-wrap gap-x-3 gap-y-4 sm:gap-x-4">
        {lines.map((line, index) => {
          const label = port(index + 1, lineName(line), lineState(line, view));
          return (
            <li>
              <a href={`#item-${line.itemId}`} aria-label={label} data-tip={label} class="flex flex-col items-center gap-1 rounded-md px-1 pt-1 pb-1.5 transition-colors hover:bg-raised">
                <span class="font-mono text-xs text-ink-2">{index + 1}</span>
                <Port state={portState(line)} class="h-8 w-10" />
              </a>
            </li>
          );
        })}
      </ul>
      <ul class="mt-5 flex flex-wrap gap-x-6 gap-y-2 text-sm text-ink-2">
        {(["on", "dashed", "off", "cut"] as const)
          .filter((state) => present.has(state))
          .map((state) => (
            <li class="flex items-center gap-2">
              <Port state={state} class="h-4 w-5" />
              {legend[state]}
            </li>
          ))}
      </ul>
    </Plate>
  );
}
