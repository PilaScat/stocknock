import { Button, Field } from "../components.js";
import type { View } from "../view.js";

export function ImportForm({ view, back }: { view: View; back: string }) {
  const { form } = view.copy.ui;
  return (
    <form method="post" action="/orders/import" enctype="multipart/form-data" class="flex w-full flex-col items-start gap-4">
      <input type="hidden" name="back" value={back} />
      <Field id="file" label={form.importHint} class="w-full">
        <input
          id="file"
          name="file"
          type="file"
          accept="application/json,.json"
          required
          class="w-full text-sm text-ink-2 file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-edge file:bg-card file:px-3 file:text-sm file:font-medium file:text-ink"
        />
      </Field>
      <Button icon="upload" label={form.importAction} />
    </form>
  );
}
