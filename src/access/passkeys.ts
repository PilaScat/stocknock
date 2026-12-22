import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { MINUTE, type Clock } from "../clock.js";
import type { Database } from "../db/database.js";
import type { Access } from "./access.js";

const RP_NAME = "Stocknock";
const USER_NAME = "admin";
export const MAX_PASSKEY_NAME = 60;
const MAX_CHALLENGES = 200;
const ALGORITHMS = [-8, -7, -257];
export const CHALLENGE_MS = 5 * MINUTE;

export interface Passkey {
  id: number;
  name: string;
  site: string;
  createdAt: number;
  usedAt: number | null;
}

interface StoredPasskey extends Passkey {
  origin: string;
  credentialId: string;
  publicKey: Uint8Array<ArrayBuffer>;
  counter: number;
  transports: string[];
}

type Purpose = "register" | "login";

export class Passkeys {
  readonly #db: Database;
  readonly #clock: Clock;
  readonly #access: Access;
  readonly #challenges = new Map<string, { purpose: Purpose; until: number }>();

  constructor(db: Database, clock: Clock, access: Access) {
    this.#db = db;
    this.#clock = clock;
    this.#access = access;
  }

  list(): Passkey[] {
    return this.#rows().map(({ id, name, site, createdAt, usedAt }) => ({ id, name, site, createdAt, usedAt }));
  }

  remove(id: number): void {
    this.#db.prepare("DELETE FROM passkeys WHERE id = ?").run(id);
  }

  async registrationOptions(origin: string): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const rpID = new URL(origin).hostname;
    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID,
      userName: USER_NAME,
      userID: this.#access.userHandle(),
      attestationType: "none",
      supportedAlgorithmIDs: ALGORITHMS,
      excludeCredentials: this.#rows()
        .filter(({ site }) => site === rpID)
        .map(({ credentialId, transports }) => ({ id: credentialId, transports })),
      authenticatorSelection: { residentKey: "required", userVerification: "required" },
    });
    this.#remember(options.challenge, "register");
    return options;
  }

  async register(origin: string, challenge: string | undefined, name: string, response: RegistrationResponseJSON): Promise<boolean> {
    const rpID = new URL(origin).hostname;
    if (!this.#spend(challenge, "register")) return false;
    const { verified, registrationInfo } = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGORITHMS,
    });
    if (!verified) return false;
    const { id, publicKey, counter, transports } = registrationInfo.credential;
    this.#db
      .prepare("INSERT INTO passkeys (credential_id, public_key, counter, transports, origin, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(id, publicKey, counter, JSON.stringify(transports ?? []), origin, name.trim().slice(0, MAX_PASSKEY_NAME) || rpID, this.#clock.now());
    return true;
  }

  async loginOptions(origin: string): Promise<PublicKeyCredentialRequestOptionsJSON> {
    const options = await generateAuthenticationOptions({ rpID: new URL(origin).hostname, userVerification: "required" });
    this.#remember(options.challenge, "login");
    return options;
  }

  async login(challenge: string | undefined, response: AuthenticationResponseJSON): Promise<boolean> {
    const passkey = this.#rows().find(({ credentialId }) => credentialId === response.id);
    if (!this.#spend(challenge, "login") || !passkey) return false;
    const { verified, authenticationInfo } = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: passkey.origin,
      expectedRPID: passkey.site,
      credential: { id: passkey.credentialId, publicKey: passkey.publicKey, counter: passkey.counter, transports: passkey.transports },
      requireUserVerification: true,
    });
    if (verified) {
      this.#db.prepare("UPDATE passkeys SET counter = ?, used_at = ? WHERE id = ?").run(authenticationInfo.newCounter, this.#clock.now(), passkey.id);
    }
    return verified;
  }

  #remember(challenge: string, purpose: Purpose): void {
    const now = this.#clock.now();
    for (const [known, { until }] of this.#challenges) {
      if (until <= now || this.#challenges.size >= MAX_CHALLENGES) this.#challenges.delete(known);
    }
    this.#challenges.set(challenge, { purpose, until: now + CHALLENGE_MS });
  }

  #spend(challenge: string | undefined, purpose: Purpose): challenge is string {
    const known = challenge === undefined ? undefined : this.#challenges.get(challenge);
    if (challenge === undefined || known?.purpose !== purpose) return false;
    this.#challenges.delete(challenge);
    return known.until > this.#clock.now();
  }

  #rows(): StoredPasskey[] {
    return this.#db
      .prepare("SELECT * FROM passkeys ORDER BY id")
      .all()
      .map((row) => ({
        id: Number(row.id),
        name: String(row.name),
        site: new URL(String(row.origin)).hostname,
        origin: String(row.origin),
        createdAt: Number(row.created_at),
        usedAt: row.used_at === null ? null : Number(row.used_at),
        credentialId: String(row.credential_id),
        publicKey: new Uint8Array(row.public_key as Uint8Array),
        counter: Number(row.counter),
        transports: JSON.parse(String(row.transports)) as string[],
      }));
  }
}
