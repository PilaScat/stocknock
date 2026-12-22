import { randomBytes } from "node:crypto";
import { hashPassword } from "../../src/access/passwords.js";
import { createApp, type AppOptions } from "../../src/web/app.js";
import type { World } from "./world.js";

export const ORIGIN = "https://stocknock.example.test";
export const PASSWORD = "correct-horse-battery";

const PASSWORD_HASH = await hashPassword(PASSWORD);

export interface Visit {
  status: number;
  location: string | null;
  headers: Headers;
  body: string;
  text: string;
}

const ENTITIES: Readonly<Record<string, string>> = { "&amp;": "&", "&#39;": "'", "&quot;": '"', "&lt;": "<", "&gt;": ">" };

export function visibleText(html: string): string {
  const withoutTags = html.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").replace(/<[^>]+>/g, " ");
  return withoutTags
    .replace(/&(amp|#39|quot|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity)
    .replace(/\s+/g, " ")
    .trim();
}

export class Visitor {
  readonly cookies = new Map<string, string>();
  readonly setCookies: string[] = [];
  readonly #app: ReturnType<typeof createApp>;
  readonly #origin: string;
  readonly #world: World;

  constructor(world: World, options: AppOptions = {}, origin = ORIGIN) {
    this.#app = createApp(world, options);
    this.#origin = origin;
    this.#world = world;
  }

  get(path: string, headers: Record<string, string> = {}): Promise<Visit> {
    return this.#send(path, { headers });
  }

  post(path: string, fields: Record<string, string | string[] | File> = {}, headers: Record<string, string> = {}): Promise<Visit> {
    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      for (const item of Array.isArray(value) ? value : [value]) form.append(name, item);
    }
    return this.#send(path, { method: "POST", body: form, headers: { origin: this.#origin, ...headers } });
  }

  postJson(path: string, body: unknown, origin = this.#origin): Promise<Visit> {
    return this.#send(path, { method: "POST", body: JSON.stringify(body), headers: { origin, "content-type": "application/json" } });
  }

  async follow(visit: Visit): Promise<Visit> {
    if (visit.location === null) throw new Error(`Status ${visit.status}, no redirect: ${visit.text}`);
    return this.get(visit.location);
  }

  signedIn(): this {
    this.#world.db.prepare("INSERT INTO admin (id, password, user_handle) VALUES (1, ?, ?)").run(PASSWORD_HASH, randomBytes(32));
    this.cookies.set("stocknock_session", this.#world.access.openSession());
    return this;
  }

  async #send(path: string, init: RequestInit & { headers: Record<string, string> }): Promise<Visit> {
    const cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await this.#app.request(`${this.#origin}${path}`, { ...init, headers: { ...init.headers, ...(cookie ? { cookie } : {}) } });
    for (const line of response.headers.getSetCookie()) {
      this.setCookies.push(line);
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
      if (/max-age=0/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const body = await response.text();
    return { status: response.status, location: response.headers.get("location"), headers: response.headers, body, text: visibleText(body) };
  }
}
