import { BadRequestException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { BracketQueryPipe } from "../bracket-query.pipe";

describe("BracketQueryPipe", () => {
	it("nests bracketed query keys into objects", () => {
		expect(new BracketQueryPipe().transform({ "filter[status][eq]": "OPEN", page: "2" })).toEqual({ filter: { status: { eq: "OPEN" } }, page: "2" });
	});

	it("leaves a value that is not a query-string record for the schema to reject", () => {
		const parsedBody = { page: 2 };

		expect(new BracketQueryPipe().transform(parsedBody)).toBe(parsedBody);
	});

	it("answers a filter it cannot nest as a 400 on the filter", () => {
		expect(() => new BracketQueryPipe().transform({ "filter[status][near]": "OPEN" })).toThrow(BadRequestException);
	});
});
