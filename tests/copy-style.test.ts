import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { copyFor, LOCALES } from "../src/i18n/index.js";

const EMOJI = /\p{Extended_Pictographic}/u;
const PERSONS = { en: /\b([Yy]ours?|[Yy]ou|[Ww]e|[Oo]ur|us|I|[Mm]y)\b/, it: /\b(tu|tuo|tua|tuoi|tue|noi|nostro|nostra|hai|puoi|devi)\b/i };
const SHARED = new Set(["stores.ca", "ui.access.password", "ui.form.store", "ui.settings.passkeys"]);

function textsIn(node: unknown, path = ""): [string, string][] {
  if (typeof node === "string") return [[path, node]];
  if (typeof node === "function") return textsIn((node as (...args: unknown[]) => unknown)(...Array<unknown>(node.length).fill("X")), path);
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, value]) => textsIn(value, path === "" ? key : `${path}.${key}`));
}

function problemsIn(root: unknown, persons: RegExp): string[] {
  return textsIn(root).flatMap(([path, text]) => [
    ...(text.includes("!") ? [`${path}: exclamation mark`] : []),
    ...(EMOJI.test(text) ? [`${path}: emoji`] : []),
    ...(text.includes("…") || text.includes("...") ? [`${path}: ellipsis`] : []),
    ...(persons.test(text) ? [`${path}: speaks to someone`] : []),
    ...(/^[^.]*\.$/.test(text) && !/Inc\.$/.test(text) ? [`${path}: trailing full stop`] : []),
  ]);
}

describe("copy style", () => {
  it.each(LOCALES)("follows docs/UI-COPY.md, in %s", (locale) => {
    expect(problemsIn(copyFor(locale), PERSONS[locale])).toEqual([]);
  });

  it("has no text left in English in the Italian copy, apart from the shared words", () => {
    const italian = new Map(textsIn(copyFor("it")));
    const same = textsIn(copyFor("en")).filter(([path, text]) => italian.get(path) === text && /\p{L}{3}/u.test(text));
    expect(same.map(([path]) => path).filter((path) => !SHARED.has(path))).toEqual([]);
  });

  it("finds what breaks the rules", () => {
    const found = problemsIn({ a: "Done!", b: "🎉 Done", c: "Wait...", d: "Your orders", e: "Saved.", f: "One. Two." }, PERSONS.en);
    expect(found).toEqual(["a: exclamation mark", "b: emoji", "c: ellipsis", "d: speaks to someone", "e: trailing full stop"]);
  });

  it("has no interface text that nothing uses", () => {
    const root = new URL("../src/", import.meta.url);
    const files = ["web/layout.tsx", "web/components.tsx", "web/http.tsx", "web/parts/order-fields.tsx", "web/parts/order-table.tsx", "web/parts/port.tsx", "web/parts/problem.tsx", "web/parts/store-line.tsx", "web/parts/timeline.tsx", "web/routes/access.tsx", "web/routes/items.tsx", "web/routes/order.tsx", "web/routes/orders.tsx", "web/routes/settings.tsx", "web/routes/share.tsx"];
    const source = files.map((file) => readFileSync(new URL(file, root), "utf8")).join("\n");
    const byCode = /^ui\.(errors\.(missing|notOpen|notPurchased|alreadyOpen|tooManyItems|noFrozenPrices|notJson|notExport|name|address|refused|taken|length|exists|wrong)|theme\.|orders\.(states|empty)\.|order\.legend\.|form\.alertKinds\.|share\.priceChoices\.|timeline\.(available|missing|unknown)|nav\.)/;
    const unused = textsIn(copyFor("en").ui, "ui").map(([path]) => path).filter((path) => !byCode.test(path) && !new RegExp(`\\b${path.split(".").at(-1) ?? ""}\\b`).test(source));
    expect(unused).toEqual([]);
  });
});
