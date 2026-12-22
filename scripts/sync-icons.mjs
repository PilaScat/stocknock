import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const source = join(root, "node_modules", "lucide-static", "icons");
const names = [
  "arrow-left", "arrow-up", "bell", "check", "chevron-right", "circle-alert", "copy", "download", "external-link", "fingerprint", "info",
  "loader-circle", "log-out", "monitor", "moon", "pencil", "plus", "refresh-cw", "search", "send", "settings", "share", "sun", "trash-2", "upload", "x",
];

function body(svg) {
  return svg
    .replace(/^[\s\S]*?<svg[^>]*>/, "")
    .replace(/<\/svg>\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const key = (name) => name.replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());
const entries = names.map((name) => `  ${key(name)}: ${JSON.stringify(body(readFileSync(join(source, `${name}.svg`), "utf8")))},`);
writeFileSync(join(root, "src", "web", "icon-set.ts"), `export const iconSet = {\n${entries.join("\n")}\n} as const;\n\nexport type IconName = keyof typeof iconSet;\n`);
console.log(`${names.length} icons`);
