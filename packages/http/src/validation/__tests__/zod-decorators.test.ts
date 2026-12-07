import "reflect-metadata";

import { HttpStatus } from "@nestjs/common";
import { ROUTE_ARGS_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { DECORATORS } from "@nestjs/swagger";
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { ApiErrorResponseDto } from "../../openapi/api-error-response.dto";
import { BracketQueryPipe } from "../bracket-query.pipe";
import { ZodBody, ZodListQuery, ZodParam, ZodParams, ZodQuery } from "../zod-request.decorators";
import { getFileResponseContract, getResponseContract, ZodFileResponse, ZodPaginatedResponse, ZodRawResponse, ZodResponse } from "../zod-response.decorators";
import { ZodValidationPipe } from "../zod-validation.pipe";

const ItemSchema = z.object({ id: z.string() }).strict();
const reflector = new Reflector();

/** What `Reflector.get` reads metadata off. */
type MetadataTarget = Parameters<Reflector["get"]>[1];

/** The route arguments a parameter decorator registers: each with its pipes. */
const RouteArgsSchema = z.record(z.string(), z.looseObject({ pipes: z.array(z.instanceof(Object)) }));
/** The documented responses of one handler, keyed by status. */
const DocumentedResponsesSchema = z.record(z.string(), z.looseObject({ description: z.string() }));

class Routes {
	public body(): void {}
	public query(): void {}
	public list(): void {}
	public params(): void {}
	public param(): void {}

	public single(): Promise<{ id: string }> {
		return Promise.resolve({ id: "a" });
	}

	public created(): Promise<{ id: string }> {
		return Promise.resolve({ id: "a" });
	}

	public page(): Promise<{ items: { id: string }[]; total: number; page: number; limit: number; totalPages: number }> {
		return Promise.resolve({ items: [], total: 0, page: 1, limit: 20, totalPages: 0 });
	}

	public raw(): Promise<{ id: string }> {
		return Promise.resolve({ id: "a" });
	}

	public file(): Promise<void> {
		return Promise.resolve();
	}
}

/** The handler function of a method (read off its property descriptor). */
function handlerOf(name: string): MetadataTarget {
	const descriptor: TypedPropertyDescriptor<MetadataTarget> | undefined = Object.getOwnPropertyDescriptor(Routes.prototype, name);
	const handler: MetadataTarget | undefined = descriptor?.value;
	if (handler === undefined) {
		throw new Error(`${name} is not a method`);
	}
	return handler;
}

function descriptorOf(name: string): PropertyDescriptor {
	const descriptor = Object.getOwnPropertyDescriptor(Routes.prototype, name);
	if (descriptor === undefined) {
		throw new Error(`${name} is not a method`);
	}
	return descriptor;
}

/** The pipe classes a parameter decorator registered on a method. */
function pipeClassesOf(name: string): readonly object[] {
	const args = RouteArgsSchema.parse(Reflect.getMetadata(ROUTE_ARGS_METADATA, Routes, name));
	return Object.values(args).flatMap((arg) => arg.pipes.map((pipe: object): object => pipe.constructor));
}

ZodBody(ItemSchema)(Routes.prototype, "body", 0);
ZodQuery(ItemSchema, { engine: "zod" })(Routes.prototype, "query", 0);
ZodListQuery(ItemSchema)(Routes.prototype, "list", 0);
ZodParams(ItemSchema)(Routes.prototype, "params", 0);
ZodParam("id", z.string())(Routes.prototype, "param", 0);
ZodResponse(ItemSchema)(Routes.prototype, "single", descriptorOf("single"));
ZodResponse(ItemSchema, { status: HttpStatus.CREATED, description: "Created" })(Routes.prototype, "created", descriptorOf("created"));
ZodPaginatedResponse(ItemSchema)(Routes.prototype, "page", descriptorOf("page"));
ZodRawResponse(ItemSchema)(Routes.prototype, "raw", descriptorOf("raw"));
ZodFileResponse({ contentTypes: ["text/csv"] })(Routes.prototype, "file", descriptorOf("file"));

describe("the request decorators", () => {
	it("validate each source with a zod pipe; a list query is nested from brackets first", () => {
		for (const name of ["body", "query", "params", "param"]) {
			expect(pipeClassesOf(name)).toStrictEqual([ZodValidationPipe]);
		}
		expect(pipeClassesOf("list")).toStrictEqual([BracketQueryPipe, ZodValidationPipe]);
	});
});

describe("the response decorators", () => {
	it("register the contract each handler's result is enforced with, and its success status", () => {
		expect(getResponseContract(handlerOf("single"))).toMatchObject({ kind: "single", schema: ItemSchema, status: HttpStatus.OK });
		expect(getResponseContract(handlerOf("created"))).toMatchObject({ kind: "single", status: HttpStatus.CREATED });
		expect(getResponseContract(handlerOf("page"))).toMatchObject({ kind: "paginated", schema: ItemSchema, status: HttpStatus.OK });
		expect(getResponseContract(handlerOf("raw"))).toMatchObject({ kind: "raw", schema: ItemSchema });
		expect(getResponseContract(handlerOf("body"))).toBeUndefined();
	});

	it("register a file route's media types, and document the error envelope for 4XX and 5XX", () => {
		expect(getFileResponseContract(handlerOf("file"))).toStrictEqual({ contentTypes: ["text/csv"], status: HttpStatus.OK });
		expect(getFileResponseContract(handlerOf("single"))).toBeUndefined();
		const documented = DocumentedResponsesSchema.parse(reflector.get<object | undefined>(DECORATORS.API_RESPONSE, handlerOf("created")));
		expect(documented["201"]).toMatchObject({ description: "Created" });
		expect(documented["4XX"]).toMatchObject({ type: ApiErrorResponseDto });
		expect(documented["5XX"]).toMatchObject({ type: ApiErrorResponseDto });
		expect(Object.keys(DocumentedResponsesSchema.parse(reflector.get<object | undefined>(DECORATORS.API_RESPONSE, handlerOf("file"))))).toStrictEqual(["200", "4XX", "5XX"]);
	});

	it("refuse to decorate anything but a method", () => {
		expect(() => {
			ZodResponse(ItemSchema)(Routes.prototype, "notAMethod", {});
		}).toThrow("Response decorators apply to methods only (notAMethod).");
	});
});
