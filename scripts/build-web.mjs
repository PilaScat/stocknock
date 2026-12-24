import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { compile, optimize } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

const root = fileURLToPath(new URL("..", import.meta.url));
const web = join(root, "src", "web");
const out = join(root, "dist", "public");
const sans = join(root, "node_modules", "@fontsource-variable", "ibm-plex-sans");
const mono = join(root, "node_modules", "@fontsource", "ibm-plex-mono");

mkdirSync(out, { recursive: true });
const compiler = await compile(readFileSync(join(web, "styles.css"), "utf8"), { base: web, onDependency: () => undefined });
const scanner = new Scanner({ sources: [{ base: join(root, "src"), pattern: "**/*.{ts,tsx,js}", negated: false }, ...compiler.sources] });
const css = optimize(compiler.build(scanner.scan()), { minify: true }).code;
writeFileSync(join(out, "app.css"), css);

cpSync(join(web, "public"), out, { recursive: true });
cpSync(join(root, "assets"), out, { recursive: true });
const embedded = (name) => `data:image/png;base64,${readFileSync(join(root, "assets", name)).toString("base64")}`;
const worker = readFileSync(join(web, "public", "sw.js"), "utf8").replace(/\/assets\/([\w-]+\.png)/g, (_, name) => embedded(name));
writeFileSync(join(out, "sw.js"), worker);
cpSync(join(sans, "files", "ibm-plex-sans-latin-wght-normal.woff2"), join(out, "plex-sans-latin.woff2"));
cpSync(join(sans, "files", "ibm-plex-sans-latin-ext-wght-normal.woff2"), join(out, "plex-sans-latin-ext.woff2"));
for (const weight of [400, 500]) cpSync(join(mono, "files", `ibm-plex-mono-latin-${weight}-normal.woff2`), join(out, `plex-mono-latin-${weight}.woff2`));
cpSync(join(sans, "LICENSE"), join(out, "plex-license.txt"));
console.log(`app.css ${css.length} bytes`);
