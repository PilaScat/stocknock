import { describe, expect, it } from "vitest";
import { copyFor, dayOf, formatDay, formatMoney } from "../src/i18n/index.js";

type Entry = [string, unknown];

function entriesOf(value: unknown, path = ""): Entry[] {
  if (typeof value !== "object" || value === null) return [[path, value]];
  return Object.entries(value).flatMap(([key, item]) => entriesOf(item, `${path}.${key}`));
}

describe("languages", () => {
  const english = entriesOf(copyFor("en"));
  const italian = new Map(entriesOf(copyFor("it")));

  it("has every text in both languages, with all its values", () => {
    expect([...italian.keys()].sort()).toEqual(english.map(([path]) => path).sort());
    for (const [path, text] of english) {
      for (const candidate of [text, italian.get(path)]) {
        if (typeof candidate !== "function") {
          expect(candidate, path).toMatch(/\S/);
          continue;
        }
        const values = Array.from({ length: candidate.length }, (_, index) => `<${index}>`);
        const written = String((candidate as (...args: string[]) => string)(...values));
        for (const value of values) expect(written, path).toContain(value);
      }
    }
  });

  it("writes money and dates the way each language does", () => {
    expect(formatMoney(123_400, "EUR", "it").replaceAll("\u00a0", " ")).toBe("1.234,00 €");
    expect(formatMoney(123_400, "USD", "en")).toBe("US$1,234.00");
    expect(formatDay("2026-12-31", "en")).toBe("31 Dec 2026");
    expect(dayOf(Date.parse("2026-12-31T23:30:00Z"), "Europe/Rome")).toBe("2027-01-01");
  });
});
