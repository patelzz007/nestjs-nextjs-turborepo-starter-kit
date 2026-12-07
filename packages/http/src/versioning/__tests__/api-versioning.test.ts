import "reflect-metadata";
import { Get, Post, SetMetadata } from "@nestjs/common";
import { FastifyAdapter, type NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterEach, describe, expect, it } from "vitest";

import { ApiVersioning, ConflictingApiVersionsError } from "../api-versioning";

type Version = "v1" | "v2" | "v3";
const versioning = new ApiVersioning<Version, "widgets">({ versions: ["v1", "v2", "v3"], uriPrefix: "api/" });

/** A method's descriptor, for applying decorators as the compiler would (the unit runner has no transform). */
function handlerOf(prototype: object, name: string): PropertyDescriptor {
	const descriptor = Object.getOwnPropertyDescriptor(prototype, name);
	if (descriptor === undefined) {
		throw new Error(`${name} is not a method`);
	}
	return descriptor;
}

/** Boots a Nest app with one controller and the versioning on. */
async function appWith(controller: new () => object): Promise<NestFastifyApplication> {
	const moduleRef = await Test.createTestingModule({ controllers: [controller] }).compile();
	const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
	versioning.enable(app);
	await app.init();
	await app.getHttpAdapter().getInstance().ready();
	return app;
}

describe("ApiVersioning", () => {
	let app: NestFastifyApplication | undefined;

	afterEach(async () => {
		await app?.close();
		app = undefined;
	});

	it("serves a handler on every version until a newer one replaces it, and a lone handler on all of them", async () => {
		class WidgetsController {
			public get(): string {
				return "get v1";
			}

			public getV3(): string {
				return "get v3";
			}

			public create(): string {
				return "create";
			}

			/** A method that is not a route: skipped, never versioned. */
			public describe(): string {
				return "not a route";
			}
		}
		Get(":id")(WidgetsController.prototype, "get", handlerOf(WidgetsController.prototype, "get"));
		Get(":id")(WidgetsController.prototype, "getV3", handlerOf(WidgetsController.prototype, "getV3"));
		versioning.since("v3")(WidgetsController.prototype, "getV3", handlerOf(WidgetsController.prototype, "getV3"));
		Post()(WidgetsController.prototype, "create", handlerOf(WidgetsController.prototype, "create"));
		versioning.controller("widgets")(WidgetsController);

		app = await appWith(WidgetsController);
		const bodies = await Promise.all(
			["/api/v1/widgets/1", "/api/v2/widgets/1", "/api/v3/widgets/1"].map(async (url: string): Promise<string> => (await app?.inject({ method: "GET", url }))?.body ?? ""),
		);
		expect(bodies).toEqual(["get v1", "get v1", "get v3"]);
		expect((await app.inject({ method: "POST", url: "/api/v3/widgets" })).body).toBe("create");
		expect(new WidgetsController().describe()).toBe("not a route");
	});

	it("groups a route with several paths by all of them", async () => {
		class PathsController {
			public both(): string {
				return "both";
			}
		}
		Get(["a", "b"])(PathsController.prototype, "both", handlerOf(PathsController.prototype, "both"));
		versioning.controller("widgets")(PathsController);

		app = await appWith(PathsController);
		expect((await app.inject({ method: "GET", url: "/api/v2/widgets/b" })).body).toBe("both");
	});

	it("refuses two handlers that answer the same route from the same version", () => {
		class ClashController {
			public first(): string {
				return "1";
			}

			public second(): string {
				return "2";
			}
		}
		Get(":id")(ClashController.prototype, "first", handlerOf(ClashController.prototype, "first"));
		Get(":id")(ClashController.prototype, "second", handlerOf(ClashController.prototype, "second"));

		expect(() => {
			versioning.controller("widgets")(ClashController);
		}).toThrow(ConflictingApiVersionsError);
		expect(new ConflictingApiVersionsError("C", "GET :id", ["first", "second"]).message).toBe(
			"C: first and second both answer GET :id from the same API version; mark the newer one with @SinceApiVersion.",
		);
	});

	it("refuses a since version that is not in the list", () => {
		class StrayController {
			public stray(): string {
				return "stray";
			}
		}
		Get()(StrayController.prototype, "stray", handlerOf(StrayController.prototype, "stray"));
		SetMetadata("api:since-version", "v9")(StrayController.prototype, "stray", handlerOf(StrayController.prototype, "stray"));

		expect(() => {
			versioning.controller("widgets")(StrayController);
		}).toThrow('stray is marked since API version "v9", which is not one of v1, v2, v3.');
	});
});
