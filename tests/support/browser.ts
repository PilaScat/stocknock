import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const KNOWN_BROWSERS = [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/microsoft-edge",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
];
const FLAGS = [
  "--headless=new",
  "--remote-debugging-port=0",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-gpu",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-sync",
  "--lang=en",
  "--host-resolver-rules=MAP plain-http.test localhost",
];
const PIXEL: Picture = { type: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64") };
const POLL_MS = 50;

type Params = Record<string, unknown>;
export interface Picture {
  type: string;
  body: Buffer;
}
interface Message {
  id?: number;
  sessionId?: string;
  method?: string;
  params?: Params;
  result?: Params;
  error?: { message: string };
}

export function findBrowser(): string {
  const path = [process.env.BROWSER_PATH, ...KNOWN_BROWSERS].find((candidate) => candidate !== undefined && existsSync(candidate));
  if (path === undefined) throw new Error("No Edge or Chrome found: give its path with BROWSER_PATH");
  return path;
}

export class Page {
  readonly problems: string[] = [];
  readonly outside: string[] = [];
  readonly workers: string[] = [];
  isClosed = false;
  readonly #call: (method: string, params?: Params) => Promise<Params>;
  readonly #close: () => Promise<void>;
  readonly #allow: (permission: string) => Promise<unknown>;

  constructor(call: (method: string, params?: Params) => Promise<Params>, close: () => Promise<void>, allow: (permission: string) => Promise<unknown>) {
    this.#call = call;
    this.#close = close;
    this.#allow = allow;
  }

  send(method: string, params?: Params): Promise<Params> {
    return this.#call(method, params);
  }

  close(): Promise<void> {
    this.isClosed = true;
    return this.#close();
  }

  async allow(permission: string): Promise<void> {
    await this.#allow(permission);
  }

  async run<T = unknown>(expression: string): Promise<T> {
    const { result, exceptionDetails } = await this.#call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`${expression}\n${JSON.stringify(exceptionDetails)}`);
    return (result as { value: T }).value;
  }

  async until(expression: string, timeoutMs = 10_000): Promise<void> {
    const end = Date.now() + timeoutMs;
    while (!(await this.run<boolean>(expression).catch(() => false))) {
      if (Date.now() > end) throw new Error(`Never true: ${expression}\n${await this.text()}`);
      await wait(POLL_MS);
    }
  }

  async open(url: string): Promise<void> {
    await this.#andLoad(() => this.#call("Page.navigate", { url }));
  }

  async submit(expression: string): Promise<void> {
    await this.#andLoad(() => this.run(expression));
  }

  text(): Promise<string> {
    return this.run<string>("document.body.innerText");
  }

  address(): Promise<string> {
    return this.run<string>("location.pathname + location.search");
  }

  async fill(values: Record<string, string>): Promise<void> {
    for (const [id, value] of Object.entries(values)) {
      await this.run(
        `(() => { const field = document.getElementById(${JSON.stringify(id)}); field.value = ${JSON.stringify(value)}; for (const kind of ["input", "change"]) field.dispatchEvent(new Event(kind, { bubbles: true })); })()`,
      );
    }
  }

  async click(selector: string): Promise<void> {
    const spot = await this.run<{ x: number; y: number }>(
      `(() => { const target = document.querySelector(${JSON.stringify(selector)}); target.scrollIntoView({ block: "center" }); const { left, top, width, height } = target.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2 }; })()`,
    );
    for (const type of ["mousePressed", "mouseReleased"]) await this.#call("Input.dispatchMouseEvent", { type, ...spot, button: "left", clickCount: 1 });
  }

  async enter(): Promise<void> {
    const key = { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" };
    await this.#andLoad(() => this.#call("Input.dispatchKeyEvent", { type: "keyDown", ...key }));
  }

  async #andLoad(action: () => Promise<unknown>): Promise<void> {
    const before = await this.run<number>("performance.timeOrigin");
    await action();
    await this.until(`performance.timeOrigin !== ${before} && document.readyState === "complete"`);
  }
}

function workersOf(origin: string, { registrations }: Params): string[] {
  return (registrations as { registrationId: string; scopeURL: string }[]).flatMap(({ registrationId, scopeURL }) => (scopeURL === `${origin}/` ? [registrationId] : []));
}

export function pressed(label: string): string {
  return `[...document.querySelectorAll("button, a, summary")].find((item) => item.checkVisibility() && item.innerText.trim() === ${JSON.stringify(label)}).click()`;
}

export class Browser {
  readonly #socket: WebSocket;
  readonly #waiting = new Map<number, { resolve: (result: Params) => void; reject: (error: Error) => void }>();
  readonly #listeners = new Set<(message: Message) => void>();
  readonly #stop: () => Promise<void>;
  #lastId = 0;

  private constructor(socket: WebSocket, stop: () => Promise<void>) {
    this.#socket = socket;
    this.#stop = stop;
    socket.addEventListener("message", ({ data }) => this.#receive(JSON.parse(String(data)) as Message));
  }

  static async start(): Promise<Browser> {
    const profile = mkdtempSync(join(tmpdir(), "stocknock-browser-"));
    const flags = [...FLAGS, ...(process.env.CI ? ["--no-sandbox"] : []), `--user-data-dir=${profile}`, "about:blank"];
    const child = spawn(findBrowser(), flags, { stdio: ["ignore", "ignore", "pipe"] });
    const ended = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    const address = await new Promise<string>((resolve, reject) => {
      let output = "";
      child.once("error", reject);
      child.once("exit", () => reject(new Error(`The browser closed at once: ${output}`)));
      child.stderr.on("data", (chunk: Buffer) => {
        output += chunk.toString();
        const found = /DevTools listening on (ws:\S+)/.exec(output)?.[1];
        if (found) resolve(found);
      });
    });
    const socket = new WebSocket(address);
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("The browser does not answer")), { once: true });
    });
    return new Browser(socket, async () => {
      await ended;
      rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    });
  }

  async close(): Promise<void> {
    await this.#send("Browser.close");
    await this.#stop();
  }

  async page(origin: string, pictureAt: (url: URL) => Picture = () => PIXEL): Promise<Page> {
    const { browserContextId } = await this.#send("Target.createBrowserContext");
    const { targetId } = await this.#send("Target.createTarget", { url: "about:blank", browserContextId, width: 1280, height: 900 });
    const { sessionId } = await this.#send("Target.attachToTarget", { targetId, flatten: true });
    const call = (method: string, params?: Params) => this.#send(method, params, String(sessionId));
    const page = new Page(
      call,
      async () => void (await this.#send("Target.disposeBrowserContext", { browserContextId })),
      (permission) => this.#send("Browser.grantPermissions", { permissions: [permission], origin, browserContextId }),
    );
    this.#listeners.add(({ sessionId: from, method, params = {} }) => {
      if (from !== sessionId) return;
      if (method === "Fetch.requestPaused") {
        this.#answer(call, page, origin, pictureAt, params).catch((error: unknown) => {
          if (!page.isClosed) page.problems.push(String(error));
        });
      }
      if (method === "ServiceWorker.workerRegistrationUpdated") page.workers.push(...workersOf(origin, params));
      if (method === "Runtime.exceptionThrown") page.problems.push(JSON.stringify(params.exceptionDetails));
      if (method === "Log.entryAdded") {
        const { level, text } = params.entry as { level: string; text: string };
        if (level === "error") page.problems.push(text);
      }
    });
    await Promise.all(["Page.enable", "Runtime.enable", "Log.enable"].map((method) => call(method)));
    await call("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
    const userAgent = await page.run<string>("navigator.userAgent");
    await call("Emulation.setUserAgentOverride", { userAgent, acceptLanguage: "en" });
    await call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
    return page;
  }

  async #answer(call: Page["send"], page: Page, origin: string, pictureAt: (url: URL) => Picture, { requestId, request }: Params): Promise<void> {
    const url = new URL((request as { url: string }).url);
    if (url.origin === origin) {
      await call("Fetch.continueRequest", { requestId });
      return;
    }
    page.outside.push(url.hostname);
    const { type, body } = pictureAt(url);
    await call("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: type }], body: body.toString("base64") });
  }

  #send(method: string, params: Params = {}, sessionId?: string): Promise<Params> {
    const id = ++this.#lastId;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject });
      this.#socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }

  #receive(message: Message): void {
    if (message.id === undefined) {
      for (const listener of this.#listeners) listener(message);
      return;
    }
    const waiting = this.#waiting.get(message.id);
    this.#waiting.delete(message.id);
    if (message.error) waiting?.reject(new Error(message.error.message));
    else waiting?.resolve(message.result ?? {});
  }
}
