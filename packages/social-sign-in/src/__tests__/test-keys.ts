import { generateKeyPairSync, type KeyObject } from "node:crypto";

import { jsonAnswer, type ScriptedAnswer } from "@kit/effect/testing";
import { Effect, Layer, Redacted, Schema } from "effect";
import { SecureRandom, Signature } from "effect/crypto";
import { Jwk, Jws, Jwt } from "effect/jose";
import { expect } from "vitest";

// Real keys for the tests (never a provider's): an RSA key per provider "rotation", an EC P-256 key like Apple's
// `.p8`. Tokens are signed with effect/jose, so the kit verifies exactly what a provider would send.

/** One signing key: its id, its private key as PKCS#8 PEM, and its public JWK. */
export interface TestKey {
	readonly kid: string;
	readonly pem: string;
	readonly jwk: Readonly<Record<string, string>>;
}

/**
 * The public half as a JWK string map.
 *
 * **Design:** SRP — the JWK fields a key set publishes.
 */
function publicJwk(publicKey: KeyObject, kid: string, alg: string): Readonly<Record<string, string>> {
	const exported = publicKey.export({ format: "jwk" });
	const fields = Object.entries(exported).filter((entry: [string, string | undefined]): entry is [string, string] => {
		const [, value] = entry;
		return value !== undefined;
	});
	return { ...Object.fromEntries(fields), kid, alg, use: "sig" };
}

/**
 * A fresh RSA signing key.
 *
 * **Design:** SRP — test fixture.
 */
export function rsaKey(kid: string): TestKey {
	const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
	return { kid, pem: privateKey.export({ type: "pkcs8", format: "pem" }), jwk: publicJwk(publicKey, kid, "RS256") };
}

/**
 * A fresh EC P-256 key (Apple's `.p8` kind).
 *
 * **Design:** SRP — test fixture.
 */
export function ecKey(kid: string): TestKey {
	const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
	return { kid, pem: privateKey.export({ type: "pkcs8", format: "pem" }), jwk: publicJwk(publicKey, kid, "ES256") };
}

const SIGNING = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));
const Claims = Schema.Record(Schema.String, Schema.Json);

/** Seconds since the epoch, now. */
export function nowSeconds(): number {
	return Math.floor(Date.now() / 1000);
}

/**
 * A compact RS256 JWT with `claims`, signed by `key`.
 *
 * **Design:** SRP — signs like a provider.
 */
export function signedToken(key: TestKey, claims: typeof Claims.Type): Promise<string> {
	return Effect.runPromise(
		Effect.provide(
			Effect.flatMap(Jwk.importPkcs8(Redacted.make(key.pem), "RS256", { kid: key.kid }), (privateKey: Jwk.PrivateKey) =>
				Effect.map(Jwt.sign(Claims, claims, privateKey), (token: Redacted.Redacted): string => Redacted.value(token)),
			),
			SIGNING,
		),
	);
}

/**
 * A compact RS256 JWS over raw `payload` JSON: claims effect/jose would refuse to sign (a provider bug, an attacker).
 *
 * **Design:** SRP — signs without the claim checks.
 */
export function signedRawToken(key: TestKey, payload: string): Promise<string> {
	return Effect.runPromise(
		Effect.provide(
			Effect.flatMap(Jwk.importPkcs8(Redacted.make(key.pem), "RS256", { kid: key.kid }), (privateKey: Jwk.PrivateKey) =>
				Effect.map(Jws.sign(new TextEncoder().encode(payload), privateKey), (token: Redacted.Redacted): string => Redacted.value(token)),
			),
			SIGNING,
		),
	);
}

/**
 * The claims of a token, unverified (to read what the kit signed).
 *
 * **Design:** SRP — test inspection.
 */
export function unverified(token: string): Promise<{ readonly header: Readonly<Record<string, string | undefined>>; readonly claims: typeof Claims.Type }> {
	return Effect.runPromise(
		Effect.map(Jwt.decodeUnverified(token), (decoded: Jwt.Unverified) => ({
			header: { kid: decoded.protectedHeader.kid, alg: decoded.protectedHeader.alg },
			claims: decoded.claims,
		})),
	);
}

/**
 * Asserts `failure` rejects with `rejection` and a message containing `text`.
 *
 * **Design:** SRP — one assertion shape for refusals.
 */
export async function expectRefusal(failure: Promise<object>, rejection: string, text: string): Promise<void> {
	await expect(failure).rejects.toMatchObject({ rejection });
	await expect(failure).rejects.toThrow(text);
}

/**
 * `claims` without the named ones (a provider that left them out).
 *
 * **Design:** SRP — test fixture.
 */
export function withoutClaims(claims: typeof Claims.Type, ...names: readonly string[]): typeof Claims.Type {
	const dropped = new Set(names);
	return Object.fromEntries(Object.entries(claims).filter(([name]: [string, typeof Schema.Json.Type]): boolean => !dropped.has(name)));
}

/**
 * The scripted answer of a JWKS URL publishing `keys`.
 *
 * **Design:** SRP — test fixture.
 */
export function keySetAnswer(...keys: readonly TestKey[]): ScriptedAnswer {
	return jsonAnswer({ keys: keys.map((key: TestKey) => key.jwk) });
}
