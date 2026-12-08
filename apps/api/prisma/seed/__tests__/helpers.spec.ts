import { DAY_MS } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { appendTo, daysAgo, daysFromNow, randomIpv4, sectionFaker, sha256BytesHex, useSeedRandom } from "../helpers";
import { DEFAULT_RANDOM_SEED } from "../seed-options";

/** How many addresses the IPv4 property check draws. */
const ADDRESS_SAMPLE_SIZE = 500;
/** Dotted-quad shape with each octet captured by name. */
const IPV4_PATTERN = /^(?<first>\d{1,3})\.(?<second>\d{1,3})\.(?<third>\d{1,3})\.(?<fourth>\d{1,3})$/u;

describe("seed helpers", () => {
	it("groups values by key in arrival order, appending to the same list in place", () => {
		const groups = new Map<string, number[]>();
		appendTo(groups, "a", 1);
		const firstList = groups.get("a");
		appendTo(groups, "b", 2);
		appendTo(groups, "a", 3);

		expect([...groups]).toStrictEqual([
			["a", [1, 3]],
			["b", [2]],
		]);
		expect(groups.get("a")).toBe(firstList);
	});

	it("draws public-looking IPv4 addresses: no 0. start, no .0 or .255 ending, every octet 0–255", () => {
		const faker = sectionFaker("ipv4-property");
		for (let drawn = 0; drawn < ADDRESS_SAMPLE_SIZE; drawn += 1) {
			const groups = IPV4_PATTERN.exec(randomIpv4(faker))?.groups;
			expect(groups).toBeDefined();
			const first = Number(groups?.first);
			const fourth = Number(groups?.fourth);
			expect(first).toBeGreaterThanOrEqual(1);
			expect(first).toBeLessThanOrEqual(254);
			expect(fourth).toBeGreaterThanOrEqual(1);
			expect(fourth).toBeLessThanOrEqual(254);
			expect(Number(groups?.second)).toBeLessThanOrEqual(255);
			expect(Number(groups?.third)).toBeLessThanOrEqual(255);
		}
	});

	it("gives each section its own reproducible sequence, derived from the run seed", () => {
		useSeedRandom(DEFAULT_RANDOM_SEED);
		const first = randomIpv4(sectionFaker("sessions"));
		expect(randomIpv4(sectionFaker("sessions"))).toBe(first);
		expect(randomIpv4(sectionFaker("other-section"))).not.toBe(first);

		useSeedRandom(DEFAULT_RANDOM_SEED + 1);
		expect(randomIpv4(sectionFaker("sessions"))).not.toBe(first);
		useSeedRandom(DEFAULT_RANDOM_SEED);
	});

	it("turns whole days into epoch milliseconds before and after now", () => {
		const before = Date.now();
		const past = daysAgo(2);
		const future = daysFromNow(3);
		const after = Date.now();

		expect(past).toBeGreaterThanOrEqual(before - 2 * DAY_MS);
		expect(past).toBeLessThanOrEqual(after - 2 * DAY_MS);
		expect(future).toBeGreaterThanOrEqual(before + 3 * DAY_MS);
		expect(future).toBeLessThanOrEqual(after + 3 * DAY_MS);
	});

	it("hashes bytes to lowercase hex SHA-256", () => {
		expect(sha256BytesHex(new TextEncoder().encode("abc"))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
	});
});
