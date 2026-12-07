import { describe, expect, it } from "vitest";

import { DeterministicUuid, InvalidUuidEpochError, SEED_UUID_DEFAULT_EPOCH_MS, uuid } from "../seed-uuid";

/** RFC 9562 version 7, variant 10xx. */
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

describe("DeterministicUuid.uuidFor", () => {
	it("keeps the ids the seed has always written (byte-identical to the retired @kit/faker uuidFor)", () => {
		// Captured from @kit/faker's `uuid.uuidFor` before the switch to @faker-js/faker: seeded rows keep their ids.
		expect(uuid.uuidFor("a", "b", 123_456_789)).toBe("0000075b-cd15-7783-a31e-abf68ccc0660");
	});

	it("is a v7 UUID carrying the default instant (2026-01-01T00:00:00Z)", () => {
		const id = uuid.uuidFor("kanban-seed", "task:1");
		expect(id).toMatch(UUID_V7);
		const TIME_HEX_DIGITS = 12;
		const HEX_RADIX = 16;
		expect(Number.parseInt(id.replace("-", "").slice(0, TIME_HEX_DIGITS), HEX_RADIX)).toBe(SEED_UUID_DEFAULT_EPOCH_MS);
	});

	it("is a pure function of (namespace, key): same pair, same id; another pair, another id", () => {
		expect(new DeterministicUuid().uuidFor("ns", "k")).toBe(uuid.uuidFor("ns", "k"));
		expect(uuid.uuidFor("ns", "k")).not.toBe(uuid.uuidFor("ns", "k2"));
		expect(uuid.uuidFor("ns", "k")).not.toBe(uuid.uuidFor("ns2", "k"));
	});

	it("accepts the edges of the 48-bit range", () => {
		const LAST_48_BIT_MS = 2 ** 48 - 1;
		expect(uuid.uuidFor("ns", "k", 0)).toMatch(/^00000000-0000-7/u);
		expect(uuid.uuidFor("ns", "k", LAST_48_BIT_MS)).toMatch(/^ffffffff-ffff-7/u);
	});

	it.each([-1, 1.5, 2 ** 48, Number.NaN])("refuses the instant %s", (epochMs: number) => {
		expect(() => uuid.uuidFor("ns", "k", epochMs)).toThrow(InvalidUuidEpochError);
	});

	it("names the bad instant in the error", () => {
		expect(new InvalidUuidEpochError(-1)).toMatchObject({ name: "InvalidUuidEpochError", epochMs: -1 });
	});
});
