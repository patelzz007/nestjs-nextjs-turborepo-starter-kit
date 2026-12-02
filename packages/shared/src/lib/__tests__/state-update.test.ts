import { describe, expect, it } from "vitest";

import { applyStateUpdate } from "../state-update";

describe("applyStateUpdate", () => {
	it("takes a value as the next state", () => {
		expect(applyStateUpdate(["b"], ["a"])).toStrictEqual(["b"]);
	});

	it("calls a function with the previous state and takes what it returns", () => {
		expect(applyStateUpdate((previous: readonly string[]) => [...previous, "b"], ["a"])).toStrictEqual(["a", "b"]);
	});
});
