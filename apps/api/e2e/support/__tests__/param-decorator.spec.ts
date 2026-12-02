import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createHttpContext, testRequest } from "../http-execution-context";
import { resolveParameter } from "../param-decorator";

/** A decorator answering the request's method, suffixed with its data. */
const MethodWith = createParamDecorator((suffix: string, context: ExecutionContext): string => `${context.switchToHttp().getRequest<{ method: string }>().method}:${suffix}`);

describe("resolveParameter", () => {
	it("calls the decorator's factory with its data and the request's context, as Nest does", () => {
		expect(resolveParameter(MethodWith("tail"), createHttpContext(testRequest({ method: "PATCH" })), z.string())).toBe("PATCH:tail");
	});

	it("reads the answer through the schema it is given", () => {
		expect(() => resolveParameter(MethodWith("tail"), createHttpContext(testRequest()), z.number())).toThrow();
	});

	it("refuses a decorator that is not a parameter decorator Nest resolves", () => {
		const plain: ParameterDecorator = (): void => {};

		expect(() => resolveParameter(plain, createHttpContext(testRequest()), z.string())).toThrow("The decorator stored no custom route argument");
	});
});
