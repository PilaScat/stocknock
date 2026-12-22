import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const assets = fileURLToPath(new URL("../assets/", import.meta.url));
const logo = readFileSync(join(assets, "logo.svg"), "utf8");
const full = logo.replace(' rx="112"', "");
const maskable = full.replace(/(<rect[^>]*\/>)([\s\S]*)(<\/svg>)/, '$1<g transform="translate(51 51) scale(0.8)">$2</g>$3');

for (const [name, svg, width] of [
  ["favicon-32.png", logo, 32],
  ["apple-touch-icon.png", full, 180],
  ["icon-192.png", logo, 192],
  ["icon-512.png", logo, 512],
  ["icon-maskable-512.png", maskable, 512],
]) {
  const png = new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng();
  writeFileSync(join(assets, name), png);
  console.log(`${name} ${png.length} bytes`);
}
