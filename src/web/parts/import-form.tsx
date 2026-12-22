import { Button, Field, buttonClass } from "../components.js";
import { cx, type View } from "../view.js";

export function ImportForm({ view, back }: { view: View; back: string }) {
  const { form } = view.copy.ui;
  return (
    <form method="post" action="/orders/import" enctype="multipart/form-data" class="flex w-full flex-col items-start gap-4">
      <input type="hidden" name="back" value={back} />
      <Field id="file" label={form.importHint} class="w-full">
        <div class="relative flex min-w-0 items-center gap-3 text-sm text-ink-2">
          <input
            id="file"
            name="file"
            type="file"
            accept="application/json,.json"
            required
            title={form.chooseFile}
            data-file
            class="peer absolute inset-0 cursor-pointer opacity-0"
          />
          <span class={cx(buttonClass("secondary"), "peer-hover:bg-raised peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent")}>{form.chooseFile}</span>
          <span class="peer-valid:hidden">{form.noFile}</span>
          <span data-file-name class="hidden min-w-0 truncate peer-valid:block">
            {form.fileChosen}
          </span>
        </div>
      </Field>
      <Button icon="upload" label={form.importAction} />
    </form>
  );
}
