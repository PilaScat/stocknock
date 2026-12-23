import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { copyFor, LOCALES } from "../src/i18n/index.js";

const EMOJI = /\p{Extended_Pictographic}/u;
const PERSONS = { en: /\b([Yy]ours?|[Yy]ou|[Ww]e|[Oo]ur|us|I|[Mm]y)\b/, it: /\b(tu|tuo|tua|tuoi|tue|noi|nostro|nostra|hai|puoi|devi)\b/i };
const SHARED = new Set(["stores.ca", "ui.access.password", "ui.form.store", "ui.settings.passkeys", "ui.shared.link"]);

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

const web = fileURLToPath(new URL("../src/web", import.meta.url));
const files = readdirSync(web, { recursive: true, encoding: "utf8" }).filter((path) => /\.tsx?$/.test(path));
const source = files.map((path) => readFileSync(join(web, path), "utf8")).join("\n");
const ALIASES: Readonly<Record<string, string>> = { settings: "text" };

function isUsed(path: string): boolean {
  const [section = "", name = ""] = path.split(".").slice(-2);
  const holders = [section, ALIASES[section]].filter(Boolean).join("|");
  return new RegExp(`\\b(${holders})\\.${name}\\b|\\{[^{}]*\\b${name}\\b[^{}]*\\} = [\\w.()"]*\\b${section};`).test(source);
}

const MOST_WORDS = { button: 3, label: 6, hint: 12 };
const SHOWN_AS: Readonly<Record<string, RegExp>> = {
  button: /<(?:Button|LinkButton|Confirm|StateButton)\b[^>]*?\blabel=\{([\w.]+)\}/g,
  label: /<(?:Field|Check|AlertOption)\b[^>]*?\blabel=\{([\w.]+)\}/g,
  hint: /<(?:Field|SettingsSection|Confirm|AlertOption)\b[^>]*?\bhint=\{([\w.]+)(?:\([^)]*\))?\}/g,
};

function textsShownAs(kind: string): string[] {
  const names = [...source.matchAll(SHOWN_AS[kind] ?? /$^/g)].flatMap(([, name = ""]) => (name.includes(".") ? [name.split(".").slice(-2).join(".")] : []));
  return [...new Set(names)].map((name) => name.replace(/^text\./, "settings."));
}

function pathsEndingWith(root: unknown, name: string): [string, string][] {
  return textsIn(root).filter(([path]) => path === name || path.endsWith(`.${name}`));
}

function wordsIn(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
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

  it.each(LOCALES)("keeps buttons, labels and hints short, in %s", (locale) => {
    const found = Object.entries(MOST_WORDS).flatMap(([kind, limit]) =>
      textsShownAs(kind).flatMap((name) => pathsEndingWith(copyFor(locale).ui, name).flatMap(([path, text]) => (wordsIn(text) > limit ? [`${kind} ${path}: ${text}`] : []))),
    );
    expect(found).toEqual([]);
    expect(textsShownAs("button")).toContain("access.withPasskey");
  });

  it("has no interface text that nothing uses", () => {
    const byCode = /^ui\.(errors\.(missing|notOpen|notPurchased|alreadyOpen|nothingBought|tooManyItems|noFrozenPrices|notJson|notExport|name|address|refused|silent|gone|unsent|taken|known|length|exists|wrong)|theme\.|store\.problems\.|orders\.(states|empty)\.|order\.legend\.|form\.alertKinds\.|share\.priceChoices\.|timeline\.(available|missing|unknown)|nav\.)/;
    const unused = textsIn(copyFor("en").ui, "ui").flatMap(([path]) => (byCode.test(path) || isUsed(path) ? [] : [path]));
    expect(unused).toEqual([]);
    expect(isUsed("ui.add.optional")).toBe(false);
  });
});
