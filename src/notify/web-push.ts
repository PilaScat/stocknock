import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign, type ECDH, type KeyObject } from "node:crypto";
import { z } from "zod";
import { DAY, HOUR, SECOND, type Clock } from "../clock.js";
import type { Settings } from "../settings.js";
import type { Notification, SendResult } from "./message.js";

const CONTACT = "https://github.com/PilaScat/stocknock";
const KEEP_MS = 3 * DAY;
const TOKEN_MS = 12 * HOUR;
const TIMEOUT_MS = 30_000;
const GONE = new Set([404, 410]);
const MAX_ENDPOINT = 2_000;
const MAX_ANSWER = 200;

const CURVE = "prime256v1";
const POINT_BYTES = 65;
const AUTH_BYTES = 16;
const SALT_BYTES = 16;
const RECORD_SIZE = 4_096;
const HEADER_BYTES = SALT_BYTES + 5 + POINT_BYTES;
const TAG_BYTES = 16;
const LAST_RECORD = Buffer.from([2]);
export const MAX_PAYLOAD = RECORD_SIZE - HEADER_BYTES - TAG_BYTES - LAST_RECORD.length;

const SERVICES: readonly (readonly [RegExp, string])[] = [
  [/^(fcm\.googleapis|jmt17\.google)\.com$/, "Google"],
  [/^updates\.push\.services\.mozilla\.com$/, "Mozilla"],
  [/^web\.push\.apple\.com$/, "Apple"],
  [/^([a-z0-9-]+\.)+notify\.windows\.com$/, "Microsoft"],
];

export function pushServiceOf(endpoint: string): string | null {
  if (!URL.canParse(endpoint)) return null;
  const { protocol, hostname, port, username } = new URL(endpoint);
  if (protocol !== "https:" || port !== "" || username !== "") return null;
  return SERVICES.find(([host]) => host.test(hostname))?.[1] ?? null;
}

const bytes = (length: number) => z.string().refine((text) => /^[\w-]+$/.test(text) && fromText(text).length === length);

export const subscriptionSchema = z.object({
  endpoint: z
    .string()
    .max(MAX_ENDPOINT)
    .refine((endpoint) => pushServiceOf(endpoint) !== null),
  keys: z.object({ p256dh: bytes(POINT_BYTES), auth: bytes(AUTH_BYTES) }),
});
export type Subscription = z.infer<typeof subscriptionSchema>;

const signingKeySchema = z.object({ kty: z.literal("EC"), crv: z.literal("P-256"), x: z.string(), y: z.string(), d: z.string() });
type SigningKey = z.infer<typeof signingKeySchema>;

function fromText(text: string): Buffer {
  return Buffer.from(text, "base64url");
}

function derive(secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Buffer {
  return Buffer.from(hkdfSync("sha256", secret, salt, info, length));
}

function newSender(): { ecdh: ECDH; salt: Buffer } {
  const ecdh = createECDH(CURVE);
  ecdh.generateKeys();
  return { ecdh, salt: randomBytes(SALT_BYTES) };
}

export function encrypt(text: string, { p256dh, auth }: Subscription["keys"], { ecdh, salt } = newSender()): Buffer<ArrayBuffer> {
  const receiver = fromText(p256dh);
  const sender = ecdh.getPublicKey();
  const secret = derive(ecdh.computeSecret(receiver), fromText(auth), Buffer.concat([Buffer.from("WebPush: info\0"), receiver, sender]), 32);
  const key = derive(secret, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = derive(secret, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  const recordSize = Buffer.alloc(4);
  recordSize.writeUInt32BE(RECORD_SIZE);
  return Buffer.concat([salt, recordSize, Buffer.from([sender.length]), sender, cipher.update(text), cipher.update(LAST_RECORD), cipher.final(), cipher.getAuthTag()]);
}

export function payloadOf({ title, body, path = "/" }: Notification): string {
  const lines = body.split("\n").filter((line) => !line.startsWith("https://"));
  for (;;) {
    const payload = JSON.stringify({ title, body: lines.join("\n"), path });
    if (lines.length === 0 || Buffer.byteLength(payload) <= MAX_PAYLOAD) return payload;
    lines.pop();
  }
}

export interface WebPushOptions {
  settings: Settings;
  clock: Clock;
  fetch?: typeof fetch;
}

export class WebPush {
  readonly #options: WebPushOptions;

  constructor(options: WebPushOptions) {
    this.#options = options;
  }

  publicKey(): string {
    const { x, y } = this.#signingKey();
    return Buffer.concat([Buffer.from([4]), fromText(x), fromText(y)]).toString("base64url");
  }

  async send({ endpoint, keys }: Subscription, notification: Notification): Promise<SendResult> {
    try {
      const doFetch = this.#options.fetch ?? fetch;
      const response = await doFetch(endpoint, {
        method: "POST",
        body: encrypt(payloadOf(notification), keys),
        headers: {
          authorization: this.#authorization(new URL(endpoint).origin),
          "content-encoding": "aes128gcm",
          "content-type": "application/octet-stream",
          ttl: String(KEEP_MS / SECOND),
          urgency: "high",
        },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const answer = await response.text();
      if (response.ok) return { ok: true };
      const error = `The push service answered ${response.status} ${answer.slice(0, MAX_ANSWER)}`.trim();
      return { ok: false, kind: GONE.has(response.status) ? "gone" : "unsent", error };
    } catch (error) {
      return { ok: false, kind: "unsent", error: `The push service did not answer: ${error instanceof Error ? error.message : "unknown error"}` };
    }
  }

  #authorization(audience: string): string {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = { aud: audience, exp: Math.floor((this.#options.clock.now() + TOKEN_MS) / SECOND), sub: CONTACT };
    const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`;
    const signature = sign("sha256", Buffer.from(unsigned), { key: this.#privateKey(), dsaEncoding: "ieee-p1363" }).toString("base64url");
    return `vapid t=${unsigned}.${signature}, k=${this.publicKey()}`;
  }

  #privateKey(): KeyObject {
    return createPrivateKey({ key: this.#signingKey(), format: "jwk" });
  }

  #signingKey(): SigningKey {
    const { settings } = this.#options;
    const saved = settings.recall("pushKey");
    if (saved !== null) return signingKeySchema.parse(JSON.parse(saved));
    const created = signingKeySchema.parse(generateKeyPairSync("ec", { namedCurve: CURVE }).privateKey.export({ format: "jwk" }));
    settings.remember("pushKey", JSON.stringify(created));
    return created;
  }
}
