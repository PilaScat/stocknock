import { createECDH } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { DAY, HOUR, MINUTE, SECOND } from "../src/clock.js";
import { MAX_PAYLOAD, encrypt, payloadOf, pushServiceOf } from "../src/notify/web-push.js";
import { createWorld, type World } from "./support/world.js";

const RFC_8291 = {
  text: "When I grow up, I want to be a watermelon",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  sender: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  body: "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
};

describe("push message", () => {
  it("is encrypted as in the example of RFC 8291", () => {
    const { text, auth, p256dh, sender, body } = RFC_8291;
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(sender, "base64url");
    expect(encrypt(text, { p256dh, auth }, { ecdh, salt: Buffer.from(body, "base64url").subarray(0, 16) }).toString("base64url")).toBe(body);
  });

  it("leaves out the links, and the last lines when it is too long", () => {
    expect(JSON.parse(payloadOf({ title: "T", body: "one\nhttps://eu.store.ui.com/x\ntwo", path: "/orders/1" }))).toEqual({ title: "T", body: "one\ntwo", path: "/orders/1" });
    const long = payloadOf({ title: "T", body: Array.from({ length: 400 }, (_, line) => `${line} è disponibile`).join("\n") });
    expect(Buffer.byteLength(long)).toBeLessThanOrEqual(MAX_PAYLOAD);
    expect(long).toContain("0 è disponibile\\n1 è disponibile");
    expect(encrypt(long, createWorld().pushService.subscription().keys).length).toBeLessThanOrEqual(4_096);
  });

  it("goes only to the push services of the browsers", () => {
    const known = ["https://fcm.googleapis.com/fcm/send/x", "https://jmt17.google.com/x", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-am3p.notify.windows.com/w/?token=x"];
    expect(known.map(pushServiceOf)).toEqual(["Google", "Google", "Mozilla", "Apple", "Microsoft"]);
    const strange = ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://me@fcm.googleapis.com/x", "https://fcm.googleapis.com.example.test/x", "https://192.168.1.1/x", "https://notify.windows.com.example.test/x", "https://xnotify.windows.com/x", "nonsense"];
    expect(strange.map(pushServiceOf)).toEqual(strange.map(() => null));
  });
});

describe("a device as destination", () => {
  let world: World;
  const subscribed = (token?: string) => JSON.stringify({ ...world.pushService.subscription(token), expirationTime: null });

  beforeEach(async () => {
    world = createWorld();
    await world.sync.round("eu", [], "timer");
  });

  it("receives the alert of an order, encrypted and signed, with the page to open", async () => {
    world.destinations.addDevice({ name: "Phone", subscription: subscribed() });
    const { id } = world.order([{ choices: [{ sku: "EYE-T-W" }] }]);
    await world.next();
    Object.assign(world.store.variant("EYE-T-W"), { status: "Available", restock: undefined });
    await world.next();
    const [alert] = world.pushService.received;
    expect(alert?.message).toEqual({ title: "Office: everything is available", body: "Available: Eye Turret, White\nTotal €179.00, VAT excluded", path: `/orders/${id}` });
    expect(alert?.claims).toEqual({ aud: "https://fcm.googleapis.com", exp: Math.floor((world.clock.now() + 12 * HOUR) / SECOND), sub: "https://github.com/PilaScat/stocknock" });
    expect(alert?.key).toBe(world.restart().push.publicKey());
    expect(Object.fromEntries(alert?.headers ?? [])).toMatchObject({ "content-encoding": "aes128gcm", ttl: String((3 * DAY) / SECOND), urgency: "high" });
    expect(world.outbox.waiting()).toEqual([]);
  });

  it("shows the service only, and keeps address and keys out of the log", () => {
    const id = world.destinations.addDevice({ name: "Phone", subscription: subscribed() });
    expect(world.destinations.list()).toEqual([{ id, name: "Phone", kind: "device", address: "Google" }]);
    const { endpoint, keys } = world.pushService.subscription();
    world.log.warn(`${endpoint} phone-token ${keys.auth} ${keys.p256dh}`);
    expect(world.lines.at(-1)).toContain('"*** *** *** ***"');
  });

  it("refuses what is not a subscription of a known service, a name taken and a device already there", async () => {
    const add = (name: string, subscription: string) => () => world.destinations.addDevice({ name, subscription });
    const { endpoint, keys } = world.pushService.subscription();
    const wrong = ["", "{}", JSON.stringify({ endpoint: "https://192.168.1.1/x", keys }), JSON.stringify({ endpoint, keys: { ...keys, auth: "c2hvcnQ" } }), JSON.stringify({ endpoint, keys: { ...keys, p256dh: "é" } })];
    for (const subscription of wrong) expect(add("Phone", subscription)).toThrow("Not a push subscription");
    expect(add(" ", subscribed())).toThrow("name is missing");
    await world.destinations.add({ name: "Mail", url: "json://mail.test" });
    expect(add("Mail", subscribed())).toThrow("already a destination called Mail");
    add("Phone", subscribed())();
    expect(add("Tablet", subscribed())).toThrow("already Phone");
    expect(add("Phone", subscribed("tablet-token"))).toThrow("already a destination called Phone");
  });

  it("keeps the alerts of a device that is gone, until it is added again", async () => {
    const id = world.destinations.addDevice({ name: "Phone", subscription: subscribed("old-token") });
    const order = world.order([{ choices: [{ sku: "DOOR-S-EU" }] }]);
    world.pushService.gone.add("old-token");
    world.outbox.add([id], { title: "first", body: "b" });
    await world.outbox.deliver();
    expect(world.outbox.waiting()).toEqual([{ destinationId: id, messages: 1, attempts: 1, failure: { kind: "gone", error: "The push service answered 410" } }]);
    expect(world.destinations.addDevice({ name: "Phone", subscription: subscribed("new-token") })).toBe(id);
    expect(world.orders.destinationIds(order.id)).toEqual([id]);
    await world.outbox.deliver();
    expect(world.pushService.received.map(({ token, message }) => [token, message.title])).toEqual([["new-token", "first"]]);
  });

  it("takes the new subscription of the same device, even before an alert is lost", () => {
    const [before, after] = [world.pushService.subscription("old-token"), world.pushService.subscription("new-token")];
    const id = world.destinations.addDevice({ name: "Phone", subscription: subscribed("old-token") });
    expect(world.destinations.deviceState(before.endpoint)).toBe("listening");
    expect(world.destinations.renewDevice({ endpoint: before.endpoint, subscription: subscribed("new-token") })).toBe(id);
    expect([before, after].map(({ endpoint }) => world.destinations.deviceState(endpoint))).toEqual(["unknown", "listening"]);
    expect(() => world.destinations.renewDevice({ endpoint: before.endpoint, subscription: subscribed("third-token") })).toThrow("No device");
    const tablet = world.destinations.addDevice({ name: "Tablet", subscription: subscribed("tablet-token") });
    expect(() => world.destinations.renewDevice({ endpoint: after.endpoint, subscription: subscribed("tablet-token") })).toThrow("already Tablet");
    expect(() => world.destinations.addDevice({ name: "Tablet", subscription: subscribed("third-token"), previous: after.endpoint })).toThrow("already a destination called Tablet");
    expect(world.destinations.addDevice({ name: "Phone", subscription: subscribed("third-token"), previous: after.endpoint })).toBe(id);
    expect(world.destinations.list().map(({ id: known, name }) => [known, name])).toEqual([[id, "Phone"], [tablet, "Tablet"]]);
  });

  it("tries again when the service refuses or does not answer, without its address in the reason", async () => {
    const id = world.destinations.addDevice({ name: "Phone", subscription: subscribed() });
    world.pushService.refusal = { status: 503, text: "later" };
    world.outbox.add([id], { title: "t", body: "b" });
    await world.outbox.deliver();
    expect(world.outbox.waiting()[0]?.failure).toEqual({ kind: "unsent", error: "The push service answered 503 later" });
    world.pushService.isOffline = true;
    expect(await world.destinations.sendTest(id, "en")).toEqual({ ok: false, kind: "unsent", error: "The push service did not answer: fetch failed" });
    world.pushService.isOffline = false;
    world.pushService.refusal = null;
    world.clock.advance(MINUTE);
    await world.outbox.deliver();
    expect(world.pushService.received).toHaveLength(1);
  });
});
