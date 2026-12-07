import { createHash } from "node:crypto";

// ============================================
// prisma/seed/seed-uuid.ts — deterministic row ids for the seed (and the specs that look seeded rows up)
// ============================================
// A seeded row keeps its id across reseeds of the same data: the id is a UUID v7 whose time bits hold a fixed instant
// and whose remaining bits come from SHA-256(`namespace:key`). Byte-identical to the retired `@kit/faker`
// `uuid.uuidFor`, so rows already in a database keep their ids. Generated values (names, amounts…) come from
// `@faker-js/faker` (seed-faker.ts); ids never do, so a new draw can never move an id.

/** UUIDs are 16 bytes. */
const UUID_BYTES = 16;
/** UUID v7: 48 bits of Unix milliseconds in bytes 0–5. */
const TIMESTAMP_BYTES = 6;
const BITS_PER_BYTE = 8;
const BYTE_VALUES = 256;
const HEX_RADIX = 16;
const HEX_BYTE_WIDTH = 2;

/** Byte positions RFC 9562 reserves: version in byte 6's high nibble, variant in byte 8's top two bits. */
const VERSION_BYTE = 6;
const VARIANT_BYTE = 8;
const LOW_NIBBLE = 0x0f;
const VARIANT_MASK = 0x3f;
const VARIANT_BITS = 0x80;
const VERSION_SHIFT = 4;
const VERSION_7 = 7;

/** The byte indexes a hyphen precedes (8-4-4-4-12 hex digits). */
const HYPHEN_BEFORE: ReadonlySet<number> = new Set([4, 6, 8, 10]);

/** The largest instant 48 bits hold (exclusive). */
const MAX_EPOCH_MS_EXCLUSIVE = 2 ** (BITS_PER_BYTE * TIMESTAMP_BYTES);

/**
 * The instant every seed id carries by default: 2026-01-01T00:00:00Z. A fixed instant keeps an id identical on every
 * run.
 */
export const SEED_UUID_DEFAULT_EPOCH_MS = 1_767_225_600_000;

/** An instant `uuidFor` cannot encode (negative, fractional, or beyond 48 bits). */
export class InvalidUuidEpochError extends RangeError {
	/**
	 * **Design:** a named error (not a bare `RangeError`), so callers and tests can tell this failure apart.
	 */
	public constructor(public readonly epochMs: number) {
		super(`uuidFor needs a whole number of milliseconds within 48 bits, got ${String(epochMs)}`);
		this.name = "InvalidUuidEpochError";
	}
}

/**
 * Derives the seed's stable row ids.
 *
 * **How to use:** `uuid.uuidFor("kanban-seed", "task:1")` → `"019b76da-a800-7…"` (the shared {@link uuid} instance).
 * **Where to use:** ids of seeded rows, and the e2e specs that look a seeded row up by its id; never for an id that
 * must be unguessable (use `crypto.randomUUID`).
 * **Design:** SRP — id derivation only (no randomness, no clock: a pure function of its inputs); stateless, so one
 * shared instance serves every seed module (callers depend on the method, not on how it hashes — OCP for a future
 * algorithm behind the same name).
 */
export class DeterministicUuid {
	/**
	 * A UUID v7 for `(namespace, key)`: `epochMs` in the time bits, then the first 80 bits of SHA-256(`namespace:key`).
	 * The same pair always gives the same id; different pairs collide only as often as 80-bit hashes do.
	 *
	 * **How to use:** `uuid.uuidFor("customer-tiers", "tier:gold")`; pass `epochMs` for another fixed instant.
	 * **Where to use:** see the class.
	 * **Design:** Template of three pure steps (time bytes, hash bytes, format), each a private helper (SRP).
	 *
	 * @throws InvalidUuidEpochError when `epochMs` is not a whole number of milliseconds within 48 bits.
	 */
	public uuidFor(namespace: string, key: string, epochMs: number = SEED_UUID_DEFAULT_EPOCH_MS): string {
		if (!Number.isSafeInteger(epochMs) || epochMs < 0 || epochMs >= MAX_EPOCH_MS_EXCLUSIVE) {
			throw new InvalidUuidEpochError(epochMs);
		}
		const entropy: readonly number[] = [
			...createHash("sha256")
				.update(`${namespace}:${key}`)
				.digest()
				.subarray(0, UUID_BYTES - TIMESTAMP_BYTES),
		];
		return this.format([...this.timestampBytes(epochMs), ...entropy]);
	}

	/**
	 * The 48-bit big-endian Unix-millisecond prefix of a UUID v7.
	 *
	 * **Design:** SRP — the time half of the id.
	 */
	private timestampBytes(epochMs: number): number[] {
		const bytes: number[] = [];
		for (let index = 0; index < TIMESTAMP_BYTES; index += 1) {
			bytes.push(Math.floor(epochMs / 2 ** (BITS_PER_BYTE * (TIMESTAMP_BYTES - 1 - index))) % BYTE_VALUES);
		}
		return bytes;
	}

	/**
	 * 16 bytes as a hyphenated UUID, with version 7 and the RFC 9562 variant written in.
	 *
	 * **Design:** SRP — formatting only.
	 */
	private format(bytes: readonly number[]): string {
		return bytes
			.map((byte: number, index: number): string => {
				let value = byte;
				if (index === VERSION_BYTE) {
					value = (byte & LOW_NIBBLE) | (VERSION_7 << VERSION_SHIFT);
				} else if (index === VARIANT_BYTE) {
					value = (byte & VARIANT_MASK) | VARIANT_BITS;
				}
				const hex = value.toString(HEX_RADIX).padStart(HEX_BYTE_WIDTH, "0");
				return HYPHEN_BEFORE.has(index) ? `-${hex}` : hex;
			})
			.join("");
	}
}

/**
 * The seed's one id deriver.
 *
 * **How to use:** `import { uuid } from "./seed-uuid"; uuid.uuidFor("payments-seed", "payment:1")`.
 * **Where to use:** seed modules and e2e specs (see {@link DeterministicUuid}).
 * **Design:** a shared stateless instance (no per-call construction); the class stays exported for tests.
 */
export const uuid: DeterministicUuid = new DeterministicUuid();
