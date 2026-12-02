import { mapValue } from "../map";

describe("mapValue", () => {
	const sizes: ReadonlyMap<string, number> = new Map([["small", 1]]);

	it("reads the value stored under a key", () => {
		expect(mapValue(sizes, "small", 0)).toBe(1);
	});

	it("stands in the fallback for a key the map does not hold", () => {
		expect(mapValue(sizes, "large", 0)).toBe(0);
	});
});
