import { BadRequestException, HttpException, HttpStatus, InternalServerErrorException, UnauthorizedException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import { ConflictError, STANDARD_ERROR_MESSAGES } from "@kit/core";
import type { CaughtValue } from "@kit/core/contracts";

import { AppErrorClassifier, ClientStatusErrorClassifier, ExceptionMapper, HttpExceptionClassifier, type ExceptionClassifier, type MappedError } from "../exception-mapper";

const PRODUCTION = { exposeInternalErrors: false };
const DEVELOPMENT = { exposeInternalErrors: true };

/** A plain Error carrying a framework-style status, as Fastify's body parser throws it. */
function taggedError(statusCode: number): Error {
	return Object.assign(new Error("Body is not valid JSON"), { statusCode });
}

describe("AppErrorClassifier", () => {
	const classifier = new AppErrorClassifier();

	it("passes an AppError's status, code, message and details through", () => {
		expect(classifier.classify(new ConflictError({ code: "EMAIL_TAKEN", message: "Email already in use", details: { field: "email" } }))).toEqual({
			httpStatus: HttpStatus.CONFLICT,
			code: "EMAIL_TAKEN",
			message: "Email already in use",
			details: { field: "email" },
		});
	});

	it("does not recognise anything else", () => {
		expect(classifier.classify(new Error("x"))).toBeNull();
	});
});

describe("HttpExceptionClassifier", () => {
	const classifier = new HttpExceptionClassifier();

	it("does not recognise a non-HTTP exception", () => {
		expect(classifier.classify(new Error("x"), PRODUCTION)).toBeNull();
	});

	it("maps a string-bodied exception to its status's standard code (a 4xx without a code of its own is BAD_REQUEST)", () => {
		expect(classifier.classify(new HttpException("Gone for good", HttpStatus.GONE), PRODUCTION)).toEqual({
			httpStatus: 410,
			code: "BAD_REQUEST",
			message: "Gone for good",
			details: undefined,
		});
	});

	it("keeps a known API code from the body's error field", () => {
		expect(classifier.classify(new UnauthorizedException({ message: "Access token has expired", error: "ACCESS_TOKEN_EXPIRED" }), PRODUCTION)).toEqual({
			httpStatus: 401,
			code: "ACCESS_TOKEN_EXPIRED",
			message: "Access token has expired",
			details: undefined,
		});
	});

	it("falls back to the exception's own message when the body has an unexpected shape", () => {
		expect(classifier.classify(new HttpException({ message: 42 }, HttpStatus.BAD_REQUEST), PRODUCTION)).toMatchObject({ code: "BAD_REQUEST", message: "Http Exception" });
	});

	it("reports the validation pipe's issues as details.issues with VALIDATION_ERROR", () => {
		const exception = new BadRequestException({ message: "Validation failed", errors: [{ path: "email", message: "Invalid email", code: "invalid_format" }] });
		expect(classifier.classify(exception, PRODUCTION)).toEqual({
			httpStatus: 400,
			code: "VALIDATION_ERROR",
			message: "Validation failed",
			details: { issues: [{ path: "email", message: "Invalid email", code: "invalid_format" }] },
		});
	});

	it("keeps a known code even when the body carries issues", () => {
		const exception = new HttpException({ message: "Already used", error: "CONFLICT", errors: [{ path: "slug", message: "taken", code: "custom" }] }, HttpStatus.BAD_REQUEST);
		expect(classifier.classify(exception, PRODUCTION)).toMatchObject({ code: "CONFLICT" });
	});

	it("turns Nest's list of messages into root issues with the standard validation message", () => {
		expect(classifier.classify(new BadRequestException(["name must be a string", "age must be a number"]), PRODUCTION)).toEqual({
			httpStatus: 400,
			code: "VALIDATION_ERROR",
			message: STANDARD_ERROR_MESSAGES.VALIDATION_ERROR,
			details: {
				issues: [
					{ path: "root", message: "name must be a string", code: "invalid" },
					{ path: "root", message: "age must be a number", code: "invalid" },
				],
			},
		});
	});

	it("keeps a known code with a list of messages", () => {
		expect(classifier.classify(new HttpException({ message: ["Already used"], error: "CONFLICT" }, HttpStatus.BAD_REQUEST), PRODUCTION)).toMatchObject({ code: "CONFLICT" });
	});

	it("forwards the body's other JSON fields as details and drops what is not JSON", () => {
		expect(classifier.classify(new HttpException({ message: "Try later", hint: "retry", retryAt: BigInt(1) }, HttpStatus.BAD_REQUEST), PRODUCTION)).toEqual({
			httpStatus: 400,
			code: "BAD_REQUEST",
			message: "Try later",
			details: { hint: "retry" },
		});
	});

	it("uses the standard message for an empty one", () => {
		expect(classifier.classify(new HttpException({ message: "" }, HttpStatus.FORBIDDEN), PRODUCTION)).toMatchObject({ message: STANDARD_ERROR_MESSAGES.FORBIDDEN });
	});

	it("hides a 5xx message and details outside development, and shows them in development", () => {
		const exception = new InternalServerErrorException({ message: "pool exhausted on shard 3", shard: 3 });
		expect(classifier.classify(exception, PRODUCTION)).toEqual({
			httpStatus: 500,
			code: "INTERNAL_ERROR",
			message: STANDARD_ERROR_MESSAGES.INTERNAL_ERROR,
			details: undefined,
		});
		expect(classifier.classify(exception, DEVELOPMENT)).toEqual({ httpStatus: 500, code: "INTERNAL_ERROR", message: "pool exhausted on shard 3", details: { shard: 3 } });
	});
});

describe("ClientStatusErrorClassifier", () => {
	const classifier = new ClientStatusErrorClassifier();

	it("answers a framework-tagged 4xx with its standard code and message", () => {
		expect(classifier.classify(taggedError(400))).toEqual({ httpStatus: 400, code: "BAD_REQUEST", message: STANDARD_ERROR_MESSAGES.BAD_REQUEST, details: undefined });
	});

	it("does not trust a 5xx tag, an untagged Error or a non-Error", () => {
		expect(classifier.classify(taggedError(503))).toBeNull();
		expect(classifier.classify(new Error("x"))).toBeNull();
		expect(classifier.classify({ statusCode: 400 })).toBeNull();
	});
});

describe("ExceptionMapper", () => {
	/** A classifier that recognises one exact value. */
	function only(value: CaughtValue, mapped: MappedError): ExceptionClassifier {
		return { classify: (exception: CaughtValue): MappedError | null => (exception === value ? mapped : null) };
	}

	const teapot: MappedError = { httpStatus: 418, code: "IM_A_TEAPOT", message: "short and stout", details: undefined };

	it("answers with the first classifier that recognises the value", () => {
		const target = new Error("target");
		const mapper = new ExceptionMapper([only(target, teapot), only(target, { ...teapot, message: "second" })]);
		expect(mapper.map(target, PRODUCTION)).toBe(teapot);
	});

	it("answers anything unrecognised as a generic 500, without details outside development", () => {
		expect(new ExceptionMapper([]).map(new TypeError("x is undefined"), PRODUCTION)).toEqual({
			httpStatus: 500,
			code: "INTERNAL_ERROR",
			message: STANDARD_ERROR_MESSAGES.INTERNAL_ERROR,
			details: undefined,
		});
	});

	it("names an unexpected Error in development, never its stack, and nothing for a non-Error", () => {
		expect(new ExceptionMapper([]).map(new TypeError("x is undefined"), DEVELOPMENT).details).toEqual({ debug: { name: "TypeError", message: "x is undefined" } });
		expect(ExceptionMapper.unexpected("boom", DEVELOPMENT).details).toBeUndefined();
	});
});
