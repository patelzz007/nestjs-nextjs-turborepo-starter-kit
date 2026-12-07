import "reflect-metadata";

import { MissingResponseContractError, ResponseContractViolationError } from "@kit/core";
import type { DataValue } from "@kit/core/contracts";
import type { CallHandler } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { ExecutionContextHost } from "@nestjs/core/helpers/execution-context-host";
import type { FastifyRequest } from "fastify";
import { firstValueFrom, of } from "rxjs";
import { beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";

import { captureFastifyRequest } from "../../__tests__/fastify-request";
import { SkipEnvelope } from "../../validation/skip-envelope.decorator";
import { ZodFileResponse, ZodPaginatedResponse, ZodRawResponse, ZodResponse } from "../../validation/zod-response.decorators";
import { ResponseInterceptor, type CorrelationIdSource } from "../response.interceptor";

const ItemSchema = z.object({ id: z.string() });
const CORRELATION: CorrelationIdSource = { resolveCorrelationId: (): string => "corr-1" };
const interceptor = new ResponseInterceptor(new Reflector(), CORRELATION);

/** Routes decorated the way controllers are. */
class Routes {
	public single(): Promise<{ id: string }> {
		return Promise.resolve({ id: "a" });
	}

	public raw(): Promise<{ id: string }> {
		return Promise.resolve({ id: "a" });
	}

	public list(): Promise<{ readonly items: readonly { readonly id: string }[] }> {
		return Promise.resolve({ items: [] });
	}

	public download(): Promise<void> {
		return Promise.resolve();
	}

	public skipped(): Promise<void> {
		return Promise.resolve();
	}

	public undeclared(): Promise<void> {
		return Promise.resolve();
	}
}

type RouteName = "single" | "raw" | "list" | "download" | "skipped" | "undeclared";

function descriptorOf(name: RouteName): PropertyDescriptor {
	const descriptor = Object.getOwnPropertyDescriptor(Routes.prototype, name);
	if (descriptor === undefined) {
		throw new Error(`${name} is not a route`);
	}
	return descriptor;
}

ZodResponse(ItemSchema)(Routes.prototype, "single", descriptorOf("single"));
ZodRawResponse(ItemSchema)(Routes.prototype, "raw", descriptorOf("raw"));
ZodPaginatedResponse(ItemSchema)(Routes.prototype, "list", descriptorOf("list"));
ZodFileResponse({ contentTypes: ["text/csv"] })(Routes.prototype, "download", descriptorOf("download"));
SkipEnvelope()(Routes.prototype, "skipped", descriptorOf("skipped"));

let jsonRequest: FastifyRequest;
let streamRequest: FastifyRequest;

beforeAll(async () => {
	jsonRequest = await captureFastifyRequest({ headers: {} });
	streamRequest = await captureFastifyRequest({ headers: { accept: "text/event-stream" } });
});

function answering(result: DataValue): CallHandler<DataValue> {
	return { handle: () => of(result) };
}

/** What an execution context names as the handler. */
type Handler = ConstructorParameters<typeof ExecutionContextHost>[2];

function routeContext(name: RouteName, request: FastifyRequest = jsonRequest): ExecutionContextHost {
	const descriptor: TypedPropertyDescriptor<Handler> = descriptorOf(name);
	const context = new ExecutionContextHost([request, {}, (): void => {}], Routes, descriptor.value);
	context.setType("http");
	return context;
}

describe("ResponseInterceptor pass-through", () => {
	it("passes an event stream, a @SkipEnvelope() route and a file download through untouched", async () => {
		const raw = { anything: "as written" };

		await expect(firstValueFrom(interceptor.intercept(routeContext("single", streamRequest), answering(raw)))).resolves.toBe(raw);
		await expect(firstValueFrom(interceptor.intercept(routeContext("skipped"), answering(raw)))).resolves.toBe(raw);
		await expect(firstValueFrom(interceptor.intercept(routeContext("download"), answering(raw)))).resolves.toBe(raw);
	});

	it("refuses a JSON route without a response contract before its result is used", async () => {
		await expect(firstValueFrom(interceptor.intercept(routeContext("undeclared"), answering({})))).rejects.toBeInstanceOf(MissingResponseContractError);
	});
});

describe("ResponseInterceptor envelopes", () => {
	it("wraps a single result with the correlation id, stripping unknown keys, and sends a raw one as the body", async () => {
		await expect(firstValueFrom(interceptor.intercept(routeContext("single"), answering({ id: "a", internal: true })))).resolves.toMatchObject({
			success: true,
			data: { id: "a" },
			meta: { correlationId: "corr-1" },
		});
		await expect(firstValueFrom(interceptor.intercept(routeContext("raw"), answering({ id: "a" })))).resolves.toStrictEqual({ id: "a" });
	});

	it("puts a page's items in data and its pagination in meta, marking a capped total", async () => {
		const page = { items: [{ id: "a" }], limit: 20, total: 1, page: 1, totalPages: 1, nextCursor: null, hasNext: false, hasPrevious: false };

		const plain = await firstValueFrom(interceptor.intercept(routeContext("list"), answering(page)));
		const capped = await firstValueFrom(interceptor.intercept(routeContext("list"), answering({ ...page, totalIsCapped: true })));

		expect(plain).toMatchObject({ success: true, data: [{ id: "a" }], meta: { total: 1, correlationId: "corr-1" } });
		expect(plain).not.toHaveProperty("meta.totalIsCapped");
		expect(capped).toMatchObject({ meta: { totalIsCapped: true } });
	});

	it("answers a result that breaks its contract as a contract violation", async () => {
		await expect(firstValueFrom(interceptor.intercept(routeContext("list"), answering({ items: "not a list" })))).rejects.toBeInstanceOf(ResponseContractViolationError);
		await expect(firstValueFrom(interceptor.intercept(routeContext("single"), answering({ id: 1 })))).rejects.toBeInstanceOf(ResponseContractViolationError);
	});
});
