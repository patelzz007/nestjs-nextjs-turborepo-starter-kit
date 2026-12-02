import type { CallHandler } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import type { DataValue } from "@workspace/shared";
import { firstValueFrom, of } from "rxjs";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { createHttpContext, testRequest } from "../../../../../../e2e/support/http-execution-context";
import { RequestContextService } from "../../../../infrastructure/context/request-context";
import { ResponseContractViolationError } from "../../../../application/errors/response-contract.error";
import { SKIP_ENVELOPE } from "../../validation/decorators/skip-envelope.decorator";
import { ZodFileResponse, ZodPaginatedResponse } from "../../validation/decorators/zod-response.decorators";
import { ResponseInterceptor } from "../response.interceptor";

const ItemSchema = z.object({ id: z.string() });

/** Routes decorated the way controllers are, read through a real execution context. */
class Routes {
	public list(): Promise<{ readonly items: readonly { readonly id: string }[] }> {
		return Promise.resolve({ items: [] });
	}

	public download(): Promise<void> {
		return Promise.resolve();
	}
}

function decorate(): void {
	const list = Object.getOwnPropertyDescriptor(Routes.prototype, "list");
	const download = Object.getOwnPropertyDescriptor(Routes.prototype, "download");
	if (list === undefined || download === undefined) {
		throw new Error("probe routes missing");
	}
	ZodPaginatedResponse(ItemSchema)(Routes.prototype, "list", list);
	ZodFileResponse({ contentTypes: ["text/csv"] })(Routes.prototype, "download", download);
}
decorate();

const interceptor = new ResponseInterceptor(new Reflector(), new RequestContextService());

function answering(result: DataValue): CallHandler<DataValue> {
	return { handle: () => of(result) };
}

function routeContext(name: "list" | "download"): ExecutionContextHost {
	return new ExecutionContextHost([testRequest(), {}, (): void => {}], Routes, Routes.prototype[name]);
}

describe("ResponseInterceptor pass-through", () => {
	it("passes an event stream, a @SkipEnvelope() route and a file download through untouched", async () => {
		const raw = { anything: "as written" };

		await expect(firstValueFrom(interceptor.intercept(createHttpContext(testRequest({ headers: { accept: "text/event-stream" } })), answering(raw)))).resolves.toBe(raw);
		await expect(firstValueFrom(interceptor.intercept(createHttpContext(testRequest(), { [SKIP_ENVELOPE]: true }), answering(raw)))).resolves.toBe(raw);
		await expect(firstValueFrom(interceptor.intercept(routeContext("download"), answering(raw)))).resolves.toBe(raw);
	});
});

describe("ResponseInterceptor paginated contracts", () => {
	const page = { items: [{ id: "a" }], limit: 20, total: 1, page: 1, totalPages: 1, nextCursor: null, hasNext: false, hasPrevious: false };

	it("marks a capped total in the pagination meta", async () => {
		const body = await firstValueFrom(interceptor.intercept(routeContext("list"), answering({ ...page, totalIsCapped: true })));

		expect(body).toMatchObject({ success: true, data: [{ id: "a" }], meta: { total: 1, totalIsCapped: true } });
	});

	it("answers a result that is not a page as a contract violation", async () => {
		await expect(firstValueFrom(interceptor.intercept(routeContext("list"), answering({ items: "not a list" })))).rejects.toBeInstanceOf(ResponseContractViolationError);
	});
});
