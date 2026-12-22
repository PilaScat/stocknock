import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { extname, join } from "node:path";

const TYPES: Readonly<Record<string, string>> = {
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

export interface Asset {
  body: Uint8Array<ArrayBuffer>;
  type: string;
  etag: string;
}

export function loadAssets(directory: string): Map<string, Asset> {
  const names = readdirSync(directory).filter((name) => extname(name) in TYPES);
  return new Map(
    names.map((name) => {
      const body = new Uint8Array(readFileSync(join(directory, name)));
      return [name, { body, type: TYPES[extname(name)] ?? "", etag: `"${createHash("sha256").update(body).digest("base64url").slice(0, 22)}"` }];
    }),
  );
}
