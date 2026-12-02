import { ignorePress, itemAt, lookupOr, type NonEmpty } from "../examples/example-support";

const STAGES: NonEmpty<string> = ["Draft", "Review", "Done"];

describe("example support", () => {
	it("reads the item at an index, counting a negative one from the end", () => {
		expect(itemAt(STAGES, 1)).toBe("Review");
		expect(itemAt(STAGES, -1)).toBe("Done");
	});

	it("falls back to the first item past either end", () => {
		expect(itemAt(STAGES, STAGES.length)).toBe("Draft");
		expect(itemAt(STAGES, -STAGES.length - 1)).toBe("Draft");
	});

	it("looks a key up in a sample table, falling back for a key it does not list", () => {
		expect(lookupOr({ todo: "To Do" }, "todo", "todo")).toBe("To Do");
		expect(lookupOr({ todo: "To Do" }, "archived", "archived")).toBe("archived");
	});

	it("does nothing on a look-only press", () => {
		expect(ignorePress).not.toThrow();
	});
});
