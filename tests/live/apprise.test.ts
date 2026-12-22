import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MINUTE } from "../../src/clock.js";
import { Apprise } from "../../src/notify/apprise.js";
import { createServices } from "../../src/services.js";
import { createWorld } from "../support/world.js";

const python = process.env.APPRISE_PYTHON;
const script = fileURLToPath(new URL("../../bridge/apprise_bridge.py", import.meta.url));

function listen(server: Server, port = 0): Promise<number> {
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve((server.address() as AddressInfo).port)));
}

describe.skipIf(!python)("the real Apprise", () => {
  const apprise = new Apprise({ python: python ?? "", script });

  it("recognises addresses without sending anything", async () => {
    expect(await apprise.check("json://127.0.0.1:9/abc")).toEqual({ ok: true });
    expect(await apprise.check("nonsense://x")).toEqual({ ok: false, kind: "refused", error: "Apprise does not recognise this address" });
  });

  it("delivers once a message held back while the receiver was off", async () => {
    const received: { title: string; message: string }[] = [];
    const server = createServer((request, response) => {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
      request.on("end", () => {
        received.push(JSON.parse(body) as (typeof received)[number]);
        response.end("ok");
      });
    });
    const port = await listen(server);
    await new Promise((resolve) => server.close(resolve));

    const { db, clock } = createWorld();
    const { destinations, outbox } = createServices({ db, clock, notifier: apprise, version: "test", sink: () => undefined });
    const id = await destinations.add({ name: "Local", url: `json://127.0.0.1:${port}/token-abcdef` });
    const message = { title: "Ufficio: tutto disponibile", body: "Disponibile: Eye Turret, White\nTotale 214,00 €, IVA esclusa" };
    outbox.add([id], message);
    await outbox.deliver();
    expect(outbox.waiting()[0]).toMatchObject({ messages: 1, attempts: 1 });
    expect(outbox.waiting()[0]?.failure?.error).not.toContain("127.0.0.1");

    await listen(server, port);
    clock.advance(MINUTE);
    await outbox.deliver();
    await outbox.deliver();
    expect(await destinations.sendTest(id, "it")).toEqual({ ok: true });
    server.close();
    expect(received.pop()?.title).toBe("Stocknock: messaggio di prova");
    expect(received.map(({ title, message: body }) => ({ title, body }))).toEqual([message]);
    expect(outbox.waiting()).toEqual([]);
  });
});
