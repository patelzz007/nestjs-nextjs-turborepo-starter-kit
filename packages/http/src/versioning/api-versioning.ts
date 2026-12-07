// Every API version serves every route (the "all versions, newest handler wins" model). `/api/v2/claims/:id` answers
// with the handler written for v2 when there is one, and with the newest older handler otherwise, so a client pinned to
// v2 never meets a missing route. A handler that replaces an older one of the same method and path says from which
// version (`since("v2")`); every other handler serves from the first version on. The controller decorator runs after
// every method decorator, so it sees all the handlers of the class: it gives each one its own range of versions, and
// Nest's URI versioning (`enable`) registers each version's literal path (`/api/v1/…`, `/api/v2/…`).

import { Controller, RequestMethod, SetMetadata, Version, VersioningType, type INestApplication } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { z } from "zod";

const SINCE_API_VERSION_METADATA = "api:since-version";

const reflector = new Reflector();

/** What `Reflector.get` reads metadata off: a controller class or one of its methods. */
type MetadataTarget = Parameters<Reflector["get"]>[1];

/** A class prototype, kept as the same object: parsing with an object schema would copy only its enumerable keys, and methods are not enumerable. */
const PrototypeSchema = z.custom<object>((value) => z.looseObject({}).safeParse(value).success);

const HandlerSchema = z.custom<MetadataTarget>((value) => z.function().safeParse(value).success);

const RequestMethodSchema = z.enum(RequestMethod);

/** A route path as Nest stores it: one string, or several. */
const RoutePathSchema = z.union([z.string(), z.array(z.string())]);

/** The version metadata a handler carries, when it carries one. */
const SinceVersionMetadataSchema = z.string().optional();

/**
 * Two handlers of one class answer the same method and path from the same version.
 *
 * **How to use:** thrown at class-decoration time by {@link ApiVersioning.controller}; fix it by marking the newer
 * handler with `since(…)`.
 * **Where to use:** never caught: it is a programming error found at boot (and by any test that loads the controller).
 * **Design:** Inheritance — an `Error` subclass with a precise message; SRP — reports one misconfiguration.
 */
export class ConflictingApiVersionsError extends Error {
	/**
	 * Names the controller, the route and the two handlers.
	 *
	 * **How to use:** `new ConflictingApiVersionsError("ClaimsController", "GET :id", ["getV1", "getV1Again"])`.
	 * **Where to use:** {@link ApiVersioning.controller} only.
	 * **Design:** SRP — builds the message.
	 */
	public constructor(controller: string, route: string, handlers: readonly string[]) {
		super(`${controller}: ${handlers.join(" and ")} both answer ${route} from the same API version; mark the newer one with @SinceApiVersion.`);
		this.name = "ConflictingApiVersionsError";
	}
}

/** One route handler and the index in the version list it serves from. */
interface VersionedHandler {
	readonly name: string;
	readonly descriptor: PropertyDescriptor;
	/** Where its versions start in the version list: 0 without `since`. */
	readonly start: number;
}

/** The product's version list and the URI segment that comes before a version. */
export interface ApiVersioningOptions<TVersion extends string> {
	/** Every version, oldest first (`["v1", "v2"]`). */
	readonly versions: readonly TVersion[];
	/** The URI prefix before the version (`"api/"` → `/api/v1/…`). */
	readonly uriPrefix: string;
}

/**
 * URI versioning over a product's version list: a controller decorator that gives every handler its range of versions,
 * a method decorator for a handler that replaces an older one, and the switch that turns Nest's URI versioning on.
 *
 * **How to use:** `const versioning = new ApiVersioning<ApiVersion, VersionedRoutePrefix>({ versions: API_VERSIONS,
 * uriPrefix: "api/" })`, then `@versioning.controller("claims")` on controllers, `@versioning.since("v2")` on a newer
 * handler, and `versioning.enable(app)` before `init()`.
 * **Where to use:** once per product (the app re-exports the bound decorators under its own names).
 * **Design:** Factory — binds the decorators to one version list (OCP: a new version is a list entry, no code
 * change); Encapsulation — the list and the metadata key are private to the instance.
 */
export class ApiVersioning<TVersion extends string, TPath extends string = string> {
	/**
	 * Binds the versioning to the product's version list.
	 *
	 * **How to use:** see the class example.
	 * **Where to use:** the product's versioning module, once.
	 * **Design:** DIP — the product's versions are injected.
	 */
	public constructor(private readonly _options: ApiVersioningOptions<TVersion>) {}

	/**
	 * The version a handler replaces its older namesakes from. Without it, a handler serves from the first version.
	 *
	 * **How to use:** `@versioning.since("v2")` on the newer handler of a method and path.
	 * **Where to use:** route handlers of a `controller(…)` class.
	 * **Design:** SRP — records one fact as metadata; the controller decorator acts on it.
	 */
	public since(version: TVersion): MethodDecorator {
		return SetMetadata(SINCE_API_VERSION_METADATA, version);
	}

	/**
	 * A business controller at `/<uriPrefix><version>/<path>`. Each handler serves from its `since` version (or the first
	 * version) up to the version a newer handler of the same method and path replaces it from. Two handlers starting at
	 * the same version throw {@link ConflictingApiVersionsError} at boot.
	 *
	 * **How to use:** `@versioning.controller("claims")` on the class (it applies Nest's `@Controller` itself).
	 * **Where to use:** every business controller; unversioned controllers (health, webhooks) use `@Controller`.
	 * **Design:** Decorator pattern over Nest's `@Controller` and `@Version`; SRP — version ranges only.
	 */
	public controller(path: TPath): ClassDecorator {
		return (target): void => {
			const prototype = PrototypeSchema.parse(Object.getOwnPropertyDescriptor(target, "prototype")?.value);
			for (const [route, handlers] of this.routeGroups(prototype)) {
				const ordered = [...handlers].sort((a: VersionedHandler, b: VersionedHandler): number => a.start - b.start);
				ordered.forEach((handler: VersionedHandler, position: number): void => {
					const next: VersionedHandler | undefined = ordered.at(position + 1);
					if (next !== undefined && next.start === handler.start) {
						throw new ConflictingApiVersionsError(target.name, route, [handler.name, next.name]);
					}
					const versions: TVersion[] = this._options.versions.slice(handler.start, next?.start);
					Version(versions)(prototype, handler.name, handler.descriptor);
				});
			}
			Controller(path)(target);
		};
	}

	/**
	 * Serves every `controller(…)` route at its versions' literal paths, the version between the URI prefix and the
	 * controller path. A controller without versions keeps its own path. Call it before `init()`.
	 *
	 * **How to use:** `versioning.enable(app)`.
	 * **Where to use:** every app (and test app) that mounts business controllers.
	 * **Design:** SRP — one switch, configured from the bound options.
	 */
	public enable(app: INestApplication): void {
		app.enableVersioning({ type: VersioningType.URI, prefix: this._options.uriPrefix });
	}

	/**
	 * The handlers of the class that are routes, grouped by method and path, each with the index it serves from.
	 *
	 * **Design:** SRP — reading Nest's route metadata; a `since` version outside the list is refused loudly.
	 */
	private routeGroups(prototype: object): Map<string, VersionedHandler[]> {
		const groups = new Map<string, VersionedHandler[]>();
		for (const name of Object.getOwnPropertyNames(prototype)) {
			const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(prototype, name);
			const handler = HandlerSchema.safeParse(descriptor?.value);
			if (name === "constructor" || descriptor === undefined || !handler.success) {
				continue;
			}
			const method = RequestMethodSchema.safeParse(reflector.get<RequestMethod | undefined>(METHOD_METADATA, handler.data));
			if (!method.success) {
				continue;
			}
			const path = RoutePathSchema.parse(reflector.get<string | string[] | undefined>(PATH_METADATA, handler.data));
			const route = `${RequestMethod[method.data]} ${[path].flat().join(", ")}`;
			const since = SinceVersionMetadataSchema.parse(reflector.get<string | undefined>(SINCE_API_VERSION_METADATA, handler.data));
			groups.set(route, [...(groups.get(route) ?? []), { name, descriptor, start: this.startOf(since, name) }]);
		}
		return groups;
	}

	/**
	 * Where a handler's versions start: 0 without `since`, otherwise the version's index in the list.
	 *
	 * **Design:** SRP — one lookup; an unknown version is a programming error, refused at boot.
	 */
	private startOf(since: string | undefined, handler: string): number {
		if (since === undefined) {
			return 0;
		}
		const start = this._options.versions.findIndex((version: TVersion): boolean => version === since);
		if (start === -1) {
			throw new Error(`${handler} is marked since API version "${since}", which is not one of ${this._options.versions.join(", ")}.`);
		}
		return start;
	}
}
