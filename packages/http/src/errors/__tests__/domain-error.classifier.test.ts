import { describe, expect, it } from "vitest";
import { z } from "zod";

import { DomainError, STANDARD_ERROR_MESSAGES, type DomainErrorDetails } from "@kit/core";

import { DomainErrorClassifier } from "../domain-error.classifier";

const ProductCodeSchema = z.enum(["EMAIL_TAKEN", "CORRUPT_STATE"]);
type ProductCode = z.output<typeof ProductCodeSchema>;

const STATUS: Readonly<Record<ProductCode, number>> = { EMAIL_TAKEN: 409, CORRUPT_STATE: 500 };

/** A domain error with any code and details. */
class Probe extends DomainError {
	public readonly code: string;

	public constructor(code: string, details: DomainErrorDetails = {}) {
		super(`probe ${code}`, details);
		this.code = code;
	}
}

const classifier = new DomainErrorClassifier<ProductCode>({ codeSchema: ProductCodeSchema, statusFor: (code: ProductCode): number => STATUS[code] });
const PRODUCTION = { exposeInternalErrors: false };
const DEVELOPMENT = { exposeInternalErrors: true };

describe("DomainErrorClassifier", () => {
	it("recognises a domain error whose code the product lists", () => {
		const error = new Probe("EMAIL_TAKEN");
		expect(classifier.known(error)).toEqual({ error, code: "EMAIL_TAKEN" });
	});

	it("does not recognise an unlisted code or a non-domain error", () => {
		expect(classifier.known(new Probe("NOT_LISTED"))).toBeNull();
		expect(classifier.known(new Error("x"))).toBeNull();
		expect(classifier.classify(new Probe("NOT_LISTED"), PRODUCTION)).toBeNull();
	});

	it("answers a 4xx domain error with its status, message and details", () => {
		expect(classifier.classify(new Probe("EMAIL_TAKEN", { field: "email" }), PRODUCTION)).toEqual({
			httpStatus: 409,
			code: "EMAIL_TAKEN",
			message: "probe EMAIL_TAKEN",
			details: { field: "email" },
		});
	});

	it("sends no details when there are none, or when they do not fit the envelope", () => {
		expect(classifier.classify(new Probe("EMAIL_TAKEN"), PRODUCTION)?.details).toBeUndefined();
		expect(classifier.classify(new Probe("EMAIL_TAKEN", { ratio: Number.POSITIVE_INFINITY }), PRODUCTION)?.details).toBeUndefined();
	});

	it("redacts a 5xx domain error outside development and shows it in development", () => {
		const error = new Probe("CORRUPT_STATE", { table: "rewards" });
		expect(classifier.classify(error, PRODUCTION)).toEqual({ httpStatus: 500, code: "CORRUPT_STATE", message: STANDARD_ERROR_MESSAGES.INTERNAL_ERROR, details: undefined });
		expect(classifier.classify(error, DEVELOPMENT)).toEqual({ httpStatus: 500, code: "CORRUPT_STATE", message: "probe CORRUPT_STATE", details: { table: "rewards" } });
	});
});
