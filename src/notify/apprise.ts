import { spawn } from "node:child_process";
import { z } from "zod";
import { redact } from "../log.js";

export interface Notification {
  title: string;
  body: string;
}

export type SendResult = { ok: true } | { ok: false; kind: "refused" | "silent"; error: string };

export interface Notifier {
  check(url: string): Promise<SendResult>;
  send(url: string, notification: Notification): Promise<SendResult>;
}

export interface AppriseOptions {
  python: string;
  script: string;
  timeoutMs?: number;
}

const TIMEOUT_MS = 60_000;
const MAX_OUTPUT = 64 * 1024;
const SHORTEST_SECRET = 6;
const answerSchema = z.object({ ok: z.boolean(), error: z.string().nullable() });

export function secretsIn(url: string): string[] {
  const parts = url.split(/[/:@?&=,]+/).filter((part) => part.length >= SHORTEST_SECRET);
  return [url, ...new Set([...parts, ...parts.map(decoded)])];
}

function decoded(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

export class Apprise implements Notifier {
  readonly #options: AppriseOptions;

  constructor(options: AppriseOptions) {
    this.#options = options;
  }

  check(url: string): Promise<SendResult> {
    return this.#ask(url, { url });
  }

  send(url: string, { title, body }: Notification): Promise<SendResult> {
    return this.#ask(url, { url, title, body });
  }

  async #ask(url: string, request: Record<string, string>): Promise<SendResult> {
    try {
      const answer = answerSchema.parse(JSON.parse(await this.#run(JSON.stringify(request))));
      if (answer.ok) return { ok: true };
      if (answer.error === null) return { ok: false, kind: "silent", error: "Apprise did not say why" };
      return { ok: false, kind: "refused", error: redact(answer.error, secretsIn(url)) };
    } catch (error) {
      return { ok: false, kind: "silent", error: `Apprise did not answer: ${redact(error instanceof Error ? error.message : "unknown error", secretsIn(url))}` };
    }
  }

  #run(input: string): Promise<string> {
    const { python, script, timeoutMs = TIMEOUT_MS } = this.#options;
    return new Promise((resolve, reject) => {
      const child = spawn(python, [script], { stdio: ["pipe", "pipe", "ignore"], timeout: timeoutMs, killSignal: "SIGKILL", windowsHide: true });
      let output = "";
      child.stdout.setEncoding("utf8").on("data", (chunk: string) => (output = (output + chunk).slice(-MAX_OUTPUT)));
      child.on("error", reject);
      child.on("close", (code, signal) => {
        if (code === 0) resolve(output);
        else reject(new Error(signal === null ? `exit code ${code}` : "it took too long"));
      });
      child.stdin.on("error", () => undefined);
      child.stdin.end(input);
    });
  }
}
