import type { Child } from "hono/jsx";
import { Button } from "../components.js";
import type { View } from "../view.js";

export function ImportForm({ view, back, children }: { view: View; back: string; children?: Child }) {
  const { form } = view.copy.ui;
  return (
    <form method="post" action="/orders/import" enctype="multipart/form-data" class="flex flex-wrap gap-2">
      <input type="hidden" name="back" value={back} />
      <div class="relative flex h-10 min-w-0 flex-1 items-center overflow-hidden rounded-lg border border-edge text-sm text-ink-2 hover:bg-raised has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent max-sm:basis-full">
        <input
          id="file"
          name="file"
          type="file"
          accept="application/json,.json"
          required
          title={form.chooseFile}
          aria-label={form.importHint}
          data-file
          class="peer absolute inset-0 size-full cursor-pointer opacity-0"
        />
        <span class="flex h-full shrink-0 items-center border-r border-edge px-4 font-medium text-ink">{form.chooseFile}</span>
        <span class="truncate px-3 peer-valid:hidden">{form.noFile}</span>
        <span data-file-name class="hidden truncate px-3 text-ink peer-valid:block">
          {form.fileChosen}
        </span>
      </div>
      <Button icon="upload" label={form.importAction} />
      {children}
    </form>
  );
}
