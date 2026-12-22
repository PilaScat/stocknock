import type { Services } from "../../services.js";
import type { StoreId } from "../../store/regions.js";
import { Button, Icon } from "../components.js";
import { moment, type View } from "../view.js";

const POLL_MS = 4_000;
const AFTER_CHECK_MS = 45_000;

export function StoreLine({ store, services, view, back }: { store: StoreId; services: Services; view: View; back: string }) {
  const { ui, stores } = view.copy;
  const { lastReadAt, lastError } = services.schedule.state(store);
  const isChecking = services.watcher.isChecking(store);
  const nextAt = services.schedule.nextAt(store, "timer");
  const parts = [
    lastReadAt === null ? ui.store.neverRead : ui.store.lastRead(moment(view, lastReadAt)),
    ...(!isChecking && nextAt > view.now ? [ui.store.nextCheck(moment(view, nextAt))] : []),
  ];
  return (
    <div class="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-ink-2">
      <span class="font-medium text-ink">{stores[store]}</span>
      {isChecking ? (
        <span class="flex items-center gap-2">
          <Icon name="loaderCircle" class="spin" />
          {lastReadAt === null ? ui.store.firstRead : ui.store.checking}
        </span>
      ) : (
        <>
          <span>{parts.join(", ")}</span>
          {lastError ? <span class="text-danger">{ui.store.problem(lastError)}</span> : null}
          <form method="post" action={`/stores/${store}/check`} class="max-sm:-ml-2">
            <input type="hidden" name="back" value={back} />
            <Button look="quiet" icon="refreshCw" label={ui.actions.checkNow} class="h-8" />
          </form>
        </>
      )}
    </div>
  );
}

export function reloadDelay(stores: readonly StoreId[], { watcher, schedule, clock }: Services): number | undefined {
  if (stores.length === 0) return undefined;
  if (stores.some((store) => watcher.isChecking(store))) return POLL_MS;
  const next = Math.min(...stores.map((store) => schedule.nextAt(store, "timer")));
  return Math.max(next - clock.now(), 0) + AFTER_CHECK_MS;
}
