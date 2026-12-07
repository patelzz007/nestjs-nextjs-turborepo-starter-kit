import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ApiResponseContractError, MAX_RESPONSE_CONTRACT_ISSUES, parseResponseContract, parseResponseText } from "../response-contract";

const SOURCE = { method: "GET", url: "http://api.test/api/v1/items/1", status: 200 };
const META = { correlationId: "corr-7", timestamp: 1_790_812_800_000 };

/** A success envelope around `data`, the shape a product's contract leaves describe. */
function envelopeOf<Data extends z.ZodType>(
	data: Data,
): z.ZodObject<{ success: z.ZodLiteral<true>; data: Data; meta: z.ZodObject<{ correlationId: z.ZodString; timestamp: z.ZodNumber }> }> {
	return z.object({ success: z.literal(true), data, meta: z.object({ correlationId: z.string(), timestamp: z.number() }) });
}

const ItemEnvelope = envelopeOf(z.object({ id: z.string(), price: z.number() }));

/** The contract error `run` throws. */
function contractErrorOf(run: () => void): ApiResponseContractError {
	try {
		run();
	} catch (error) {
		if (error instanceof ApiResponseContractError) {
			return error;
		}
		throw error;
	}
	throw new Error("expected an ApiResponseContractError");
}

describe("parseResponseText", () => {
	it("reads an empty body as null (a 204, or an endpoint that answers nothing)", () => {
		expect(parseResponseText(z.null(), "", SOURCE)).toBeNull();
	});

	it("parses JSON text with the schema", () => {
		expect(parseResponseText(ItemEnvelope, JSON.stringify({ success: true, data: { id: "a", price: 3 }, meta: META }), SOURCE)).toEqual({
			success: true,
			data: { id: "a", price: 3 },
			meta: META,
		});
	});

	it("refuses a body that is not JSON with the same typed error as a mismatching one, at the root", () => {
		const error = contractErrorOf(() => {
			parseResponseText(z.null(), "<html>", SOURCE);
		});

		expect(error.issues).toEqual([{ path: "root", message: "Response body is not valid JSON" }]);
	});
});

describe("parseResponseContract", () => {
	it("returns the parsed envelope and strips fields the contract does not declare (additive API fields never break a client)", () => {
		const parsed = parseResponseContract(ItemEnvelope, { success: true, data: { id: "a", price: 3, addedLater: "new" }, meta: { ...META, region: "eu" } }, SOURCE);

		expect(parsed).toEqual({ success: true, data: { id: "a", price: 3 }, meta: META });
	});

	it("throws a typed ApiResponseContractError naming the request and the failing paths — never the body values", () => {
		const error = contractErrorOf(() => {
			parseResponseContract(ItemEnvelope, { success: true, data: { id: "a", price: "secret-value" }, meta: META }, SOURCE);
		});

		expect(error).toBeInstanceOf(Error);
		expect(error.name).toBe("ApiResponseContractError");
		expect(error.method).toBe("GET");
		expect(error.url).toBe(SOURCE.url);
		expect(error.status).toBe(SOURCE.status);
		expect(error.issues.map((issue) => issue.path)).toEqual(["data.price"]);
		expect(error.message).toContain("GET http://api.test/api/v1/items/1 (HTTP 200)");
		expect(error.message).toContain("data.price");
		expect(error.message).not.toContain("secret-value");
	});

	it("reports a root-level mismatch as `root`", () => {
		expect(() => parseResponseContract(ItemEnvelope, "not an envelope", SOURCE)).toThrow(/root:/);
	});

	it("keeps at most MAX_RESPONSE_CONTRACT_ISSUES issues", () => {
		const ManyEnvelope = envelopeOf(z.array(z.number()));
		const body = { success: true, data: Array.from({ length: MAX_RESPONSE_CONTRACT_ISSUES * 2 }, (_value, index: number): string => `x${String(index)}`), meta: META };

		const error = contractErrorOf(() => {
			parseResponseContract(ManyEnvelope, body, SOURCE);
		});

		expect(error.issues).toHaveLength(MAX_RESPONSE_CONTRACT_ISSUES);
	});
});
