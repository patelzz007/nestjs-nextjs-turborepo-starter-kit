import { itemAt } from "../array";

describe("itemAt", () => {
	const letters = ["a", "b", "c"];

	it("reads the item at an index, counting a negative one from the end", () => {
		expect(itemAt(letters, 1, "?")).toBe("b");
		expect(itemAt(letters, -1, "?")).toBe("c");
	});

	it("gives the fallback past either end, and for an empty list", () => {
		expect(itemAt(letters, 3, "?")).toBe("?");
		expect(itemAt(letters, -4, "?")).toBe("?");
		expect(itemAt([], 0, "?")).toBe("?");
	});
});
