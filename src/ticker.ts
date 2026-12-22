import type { Services } from "./services.js";

export function createTicker({ watcher, updates, log }: Services): () => Promise<void> {
  let running: Promise<void> | null = null;
  return () => {
    running ??= Promise.all([watcher.tick(), updates.refresh()])
      .then(() => undefined)
      .catch((error: unknown) => log.error("tick failed", { error }))
      .finally(() => (running = null));
    return running;
  };
}
