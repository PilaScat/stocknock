import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import type { Subscription } from "../../src/notify/web-push.js";

const HOST = "fcm.googleapis.com";

export interface Received {
  token: string;
  message: { title: string; body: string; path: string };
  headers: Headers;
  claims: { aud: string; exp: number; sub: string };
  key: string;
}

function derive(secret: Uint8Array, salt: Uint8Array, info: string | Uint8Array, length: number): Uint8Array {
  return new Uint8Array(hkdfSync("sha256", secret, salt, info, length));
}

export class FakePush {
  readonly received: Received[] = [];
  readonly gone = new Set<string>();
  isOffline = false;
  refusal: { status: number; text: string } | null = null;
  readonly #device = createECDH("prime256v1");
  readonly #auth = randomBytes(16);

  constructor() {
    this.#device.generateKeys();
  }

  static isFor(input: string | URL | Request): boolean {
    return new URL(input instanceof Request ? input.url : input).hostname === HOST;
  }

  subscription(token = "phone-token"): Subscription {
    return { endpoint: `https://${HOST}/fcm/send/${token}`, keys: { p256dh: this.#device.getPublicKey("base64url"), auth: this.#auth.toString("base64url") } };
  }

  readonly fetch: typeof fetch = (input, init) => {
    const token = new URL(input instanceof Request ? input.url : input).pathname.split("/").at(-1) ?? "";
    if (this.isOffline) return Promise.reject(new TypeError("fetch failed"));
    if (this.refusal) return Promise.resolve(new Response(this.refusal.text, { status: this.refusal.status }));
    if (this.gone.has(token)) return Promise.resolve(new Response("", { status: 410 }));
    const headers = new Headers(init?.headers);
    this.received.push({ token, headers, message: JSON.parse(this.#decrypt(Buffer.from(init?.body as Uint8Array))) as Received["message"], ...this.#signed(headers) });
    return Promise.resolve(new Response("", { status: 201 }));
  };

  #decrypt(body: Buffer): string {
    const [salt, sender] = [body.subarray(0, 16), body.subarray(21, 86)];
    const info = Buffer.concat([Buffer.from("WebPush: info\0"), this.#device.getPublicKey(), sender]);
    const secret = derive(this.#device.computeSecret(sender), this.#auth, info, 32);
    const decipher = createDecipheriv("aes-128-gcm", derive(secret, salt, "Content-Encoding: aes128gcm\0", 16), derive(secret, salt, "Content-Encoding: nonce\0", 12));
    decipher.setAuthTag(body.subarray(-16));
    const padded = Buffer.concat([decipher.update(body.subarray(86, -16)), decipher.final()]);
    return padded.subarray(0, padded.lastIndexOf(2)).toString("utf8");
  }

  #signed(headers: Headers): Pick<Received, "claims" | "key"> {
    const [, token = "", key = ""] = /^vapid t=([\w.-]+), k=([\w-]+)$/.exec(headers.get("authorization") ?? "") ?? [];
    const [head = "", claims = "", signature = ""] = token.split(".");
    const point = Buffer.from(key, "base64url");
    const [x, y] = [point.subarray(1, 33), point.subarray(33)].map((half) => half.toString("base64url"));
    const publicKey = createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" });
    const isSigned = verify("sha256", Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(signature, "base64url"));
    if (!isSigned) throw new Error("The signature of the push message is wrong");
    return { claims: JSON.parse(Buffer.from(claims, "base64url").toString()) as Received["claims"], key };
  }
}
