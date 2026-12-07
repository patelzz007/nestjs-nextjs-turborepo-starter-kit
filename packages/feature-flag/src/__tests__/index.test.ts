import { describe, expect, it } from "vitest";

import { BUCKETS, bucketOf, experimentTrafficSeed, experimentVariantSeed, isWithinPercentage, rolloutSeed, variantAt } from "../index";

describe("stable buckets", () => {
	it("puts the same subject in the same bucket every time, within 0–99", () => {
		const bucket = bucketOf("checkout", "user-1");

		expect(bucket).toBe(bucketOf("checkout", "user-1"));
		expect(bucket).toBeGreaterThanOrEqual(0);
		expect(bucket).toBeLessThan(BUCKETS);
	});

	it("lets a subject in when its bucket is under the percentage, so raising it only adds subjects", () => {
		const bucket = bucketOf("checkout", "user-1");

		expect(isWithinPercentage("checkout", "user-1", bucket)).toBe(false);
		expect(isWithinPercentage("checkout", "user-1", bucket + 1)).toBe(true);
		expect(isWithinPercentage("checkout", "user-1", BUCKETS)).toBe(true);
	});

	it("seeds a flag by its key and an experiment by its salt, apart for traffic and variant", () => {
		expect(rolloutSeed("checkout")).toBe("checkout");
		expect(experimentTrafficSeed("s1")).toBe("experiment:s1:traffic");
		expect(experimentVariantSeed("s1")).toBe("experiment:s1:variant");
	});

	it("gives a bucket the variant whose slice holds it, or none past the allocations", () => {
		const variants = [
			{ name: "control", allocation: 50 },
			{ name: "bold", allocation: 30 },
		];

		expect(variantAt(variants, 0)?.name).toBe("control");
		expect(variantAt(variants, 50)?.name).toBe("bold");
		expect(variantAt(variants, 80)).toBeNull();
	});
});
