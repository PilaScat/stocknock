import { beforeEach, describe, expect, it } from "vitest";
import { SESSION_MS } from "../src/access/access.js";
import { LOCK_ATTEMPTS, LOCK_MS } from "../src/access/lockout.js";
import { CHALLENGE_MS } from "../src/access/passkeys.js";
import { FakeAuthenticator } from "./support/authenticator.js";
import { createWorld, type World } from "./support/world.js";

const SITE = "https://stocknock.example.test";
const PASSWORD = "correct-horse-battery";

let world: World;

beforeEach(async () => {
  world = createWorld();
  await world.access.create(PASSWORD);
});

describe("password", () => {
  it("is created once and never stored in clear", async () => {
    await expect(world.access.create("another-password")).rejects.toMatchObject({ code: "exists" });
    expect(await world.access.matches(PASSWORD)).toBe(true);
    expect(await world.access.matches(`${PASSWORD}!`)).toBe(false);
    expect(await world.access.matches("x".repeat(10_000))).toBe(false);
    expect(JSON.stringify(world.db.prepare("SELECT * FROM admin").all())).not.toContain(PASSWORD);
  });

  it("must be long enough", async () => {
    const empty = createWorld();
    await expect(empty.access.create("short")).rejects.toMatchObject({ code: "length" });
    expect(empty.access.hasAdmin()).toBe(false);
    expect(() => empty.access.userHandle()).toThrow();
    expect(await empty.access.matches("short")).toBe(false);
  });

  it("closes every session when it changes", async () => {
    const token = world.access.openSession();
    await world.access.change("a-brand-new-password");
    expect(world.access.isOpen(token)).toBe(false);
    expect(await world.access.matches(PASSWORD)).toBe(false);
    expect(await world.access.matches("a-brand-new-password")).toBe(true);
  });
});

describe("sessions", () => {
  it("last thirty days, survive a restart and are stored hashed", () => {
    const token = world.access.openSession();
    expect(JSON.stringify(world.db.prepare("SELECT * FROM sessions").all())).not.toContain(token);
    world.clock.advance(SESSION_MS - 1);
    expect(world.restart().access.isOpen(token)).toBe(true);
    world.clock.advance(1);
    expect(world.access.isOpen(token)).toBe(false);
    world.access.openSession();
    expect(world.db.prepare("SELECT count(*) AS n FROM sessions").get()).toEqual({ n: 1 });
  });

  it("end on sign out", () => {
    const [mine, other] = [world.access.openSession(), world.access.openSession()];
    world.access.closeSession(mine);
    world.access.closeSession(undefined);
    expect([world.access.isOpen(mine), world.access.isOpen(other), world.access.isOpen(undefined)]).toEqual([false, true, false]);
  });
});

describe("lockout", () => {
  it("stops an address after five attempts, for fifteen minutes from the last one", () => {
    const attempts = Array.from({ length: LOCK_ATTEMPTS + 1 }, () => world.lockout.tryOnce("10.0.0.1"));
    expect(attempts).toEqual([true, true, true, true, true, false]);
    expect(world.lockout.tryOnce("10.0.0.2")).toBe(true);
    world.clock.advance(LOCK_MS - 1);
    expect(world.lockout.tryOnce("10.0.0.1")).toBe(false);
    world.clock.advance(1);
    expect(world.lockout.tryOnce("10.0.0.1")).toBe(true);
  });

  it("forgets the attempts after a good one", () => {
    for (let round = 0; round < 3; round++) {
      for (let attempt = 1; attempt < LOCK_ATTEMPTS; attempt++) expect(world.lockout.tryOnce("10.0.0.1")).toBe(true);
      world.lockout.succeeded("10.0.0.1");
    }
  });

  it("does not grow without limit", () => {
    for (let index = 0; index < 1_200; index++) world.lockout.tryOnce(`10.0.${index >> 8}.${index & 255}`);
    expect(world.lockout.tryOnce("10.0.4.175")).toBe(true);
  });
});

describe("passkeys", () => {
  const register = async (key: FakeAuthenticator, name = "Laptop") => {
    const { challenge } = await world.passkeys.registrationOptions(SITE);
    return world.passkeys.register(SITE, challenge, name, key.register(challenge, SITE));
  };

  it("sign in after being added", async () => {
    const key = new FakeAuthenticator();
    expect(await register(key)).toBe(true);
    expect(world.passkeys.list()).toMatchObject([{ name: "Laptop", site: "stocknock.example.test", usedAt: null }]);
    const { challenge } = await world.passkeys.loginOptions(SITE);
    expect(await world.passkeys.login(challenge, key.login(challenge, SITE))).toBe(true);
    expect(world.passkeys.list()[0]?.usedAt).toBe(world.clock.now());
    const { excludeCredentials } = await world.passkeys.registrationOptions(SITE);
    expect(excludeCredentials).toHaveLength(1);
  });

  it("take the site as a name when none is given", async () => {
    await register(new FakeAuthenticator(), "  ");
    expect(world.passkeys.list()[0]?.name).toBe("stocknock.example.test");
  });

  it("use a challenge once, for five minutes, and only for its purpose", async () => {
    const key = new FakeAuthenticator();
    await register(key);
    const { challenge } = await world.passkeys.loginOptions(SITE);
    const answer = key.login(challenge, SITE);
    expect(await world.passkeys.login(challenge, answer)).toBe(true);
    expect(await world.passkeys.login(challenge, answer)).toBe(false);
    const late = await world.passkeys.loginOptions(SITE);
    world.clock.advance(CHALLENGE_MS);
    expect(await world.passkeys.login(late.challenge, key.login(late.challenge, SITE))).toBe(false);
    const other = await world.passkeys.registrationOptions(SITE);
    expect(await world.passkeys.login(other.challenge, key.login(other.challenge, SITE))).toBe(false);
    expect(await world.passkeys.login(undefined, key.login("none", SITE))).toBe(false);
    expect(await world.passkeys.register(SITE, undefined, "x", key.register("none", SITE))).toBe(false);
  });

  it("refuse another site and an unknown or deleted key", async () => {
    const key = new FakeAuthenticator();
    await register(key);
    const evil = "https://stocknock.example.org";
    const first = await world.passkeys.loginOptions(evil);
    await expect(world.passkeys.login(first.challenge, key.login(first.challenge, evil))).rejects.toThrow();
    const third = await world.passkeys.loginOptions(SITE);
    expect(await world.passkeys.login(third.challenge, new FakeAuthenticator().login(third.challenge, SITE))).toBe(false);
    world.passkeys.remove(world.passkeys.list()[0]?.id ?? 0);
    const fourth = await world.passkeys.loginOptions(SITE);
    expect(await world.passkeys.login(fourth.challenge, key.login(fourth.challenge, SITE))).toBe(false);
  });

  it("refuse an answer signed for another port of the same host", async () => {
    const key = new FakeAuthenticator();
    await register(key);
    const neighbour = `${SITE}:8443`;
    const { challenge } = await world.passkeys.loginOptions(neighbour);
    await expect(world.passkeys.login(challenge, key.login(challenge, neighbour))).rejects.toThrow("origin");
  });

  it("keep a limited number of open challenges", async () => {
    const key = new FakeAuthenticator();
    await register(key);
    const { challenge } = await world.passkeys.loginOptions(SITE);
    for (let index = 0; index < 200; index++) await world.passkeys.loginOptions(SITE);
    expect(await world.passkeys.login(challenge, key.login(challenge, SITE))).toBe(false);
  });
});
