import { BadRequestException, Injectable, type PipeTransform } from "@nestjs/common";
import Ajv, { type ErrorObject, type ValidateFunction } from "ajv";
import { JsonObjectSchema, JsonPrimitiveSchema, JsonRecordSchema, JsonValueSchema, type JsonObject, type JsonValue } from "@kit/core/contracts";
import { type z as ZodV4, array, custom, email, string, toJSONSchema, union, url, uuid } from "zod/v4";

import { nullableAsTypeLists } from "./json-schema-nullable";

/**
 * How a {@link ZodValidationPipe} validates:
 *
 * - `"ajv+zod"` (default) — Ajv first (fast structural rejection and type
 *   coercion of query-string / path values), then `schema.safeParse()` on the
 *   coerced value; returns the PARSED output. Zod is the single runtime
 *   contract, so the handler always receives exactly what the shared schema
 *   produces: trims, lower-casing (canonical emails), defaults and refinements
 *   (cross-field rules such as "exactly one of" or "reason required when
 *   rejected") are never skipped.
 * - `"zod"` — `schema.safeParse()` only. Used by `@ZodListQuery`, whose
 *   bracket grammar is normalized by preprocess steps before any JSON-Schema
 *   check could apply.
 * - `"ajv"` — the JSON-Schema check alone, returning the coerced input. An
 *   explicit opt-out for a hot path whose schema has no transforms, defaults
 *   beyond JSON Schema, or refinements; never the default, because it would
 *   silently skip any rule JSON Schema cannot express.
 */
export interface ZodValidationPipeOptions {
	readonly engine: "ajv" | "zod" | "ajv+zod";
}

/**
 * Validation pipe backed by a COMPILED JSON-Schema validator instead of a
 * per-request Zod parse.
 *
 * Zod stays the single source of truth for every schema (the same `apiContract`
 * input schemas the client uses) — this pipe just compiles them into Ajv
 * validators ONCE at first use and reuses the compiled function. The hot-path
 * win is real: Zod's runtime parse is the slowest part of request validation,
 * and Ajv's compiled checks are several times faster for the shapes this API
 * validates.
 *
 * The error contract matches the previous Zod pipe exactly:
 * `{ message: "Validation failed", errors: [{ path, message }] }` — clients
 * and tests that asserted on it keep working unchanged.
 *
 * **How to use:** through `@ZodBody` / `@ZodQuery` / `@ZodParams` / `@ZodParam` / `@ZodListQuery`; rarely directly.
 * **Where to use:** every validated route input.
 * **Design:** NestJS pipe; the engine is configuration (Strategy: Ajv, zod, or both); validators compiled once and cached.
 */
@Injectable()
export class ZodValidationPipe implements PipeTransform<JsonValue, JsonValue> {
	private readonly _schema: ZodV4.ZodType;
	private readonly _options: ZodValidationPipeOptions;

	/**
	 * Binds the pipe to one schema and engine (default: Ajv check, then zod parse).
	 *
	 * **How to use:** `new ZodValidationPipe(CreateOrderSchema, { engine: "zod" })`.
	 * **Where to use:** the request decorators.
	 * **Design:** constructor configuration.
	 */
	public constructor(schema: ZodV4.ZodType, options: ZodValidationPipeOptions = { engine: "ajv+zod" }) {
		this._schema = schema;
		this._options = options;
	}

	/**
	 * The validated (and, with zod, parsed) value, or a 400 with `{ message, errors: [{ path, message, code }] }`.
	 *
	 * **How to use:** called by NestJS in the parameter's pipe chain.
	 * **Where to use:** route inputs.
	 * **Design:** pipe step (one validation contract for every engine).
	 */
	public transform(value: JsonValue): JsonValue {
		if (this._options.engine === "zod") {
			return this.parseWithZod(value);
		}
		const validator: ValidateFunction = this.getValidator();

		if (validator(value)) {
			return this._options.engine === "ajv+zod" ? this.parseWithZod(value) : value;
		}

		const issues: readonly { readonly path: string; readonly message: string; readonly code: string }[] = AjvErrorsSchema.parse(validator.errors).map(
			(error: ErrorObject): { readonly path: string; readonly message: string; readonly code: string } => ({
				path: error.instancePath.replace(/^\//, "").replace(/\//g, ".") || "root",
				message: this.formatErrorMessage(error),
				code: error.keyword,
			}),
		);

		throw new BadRequestException({
			message: "Validation failed",
			errors: issues,
			statusCode: 400,
		});
	}

	/**
	 * Zod engine: runs the schema itself (preprocess / refinements included) and
	 * returns its PARSED output. Same `{ message, errors }` failure body as the
	 * Ajv path, so clients and the global filter see one validation contract.
	 *
	 * **Design:** private engine step.
	 */
	private parseWithZod(value: JsonValue): JsonValue {
		const result = this._schema.safeParse(value);
		if (result.success) {
			return JsonValueSchema.parse(result.data);
		}
		const issues: readonly { readonly path: string; readonly message: string; readonly code: string }[] = result.error.issues.map(
			(issue): { readonly path: string; readonly message: string; readonly code: string } => ({
				path: issue.path.length > 0 ? issue.path.map((segment): string => String(segment)).join(".") : "root",
				message: issue.message,
				code: issue.code,
			}),
		);
		throw new BadRequestException({
			message: "Validation failed",
			errors: issues,
			statusCode: 400,
		});
	}

	/**
	 * Format a human-readable error message from an Ajv error.
	 *
	 * **Design:** private formatter (one message per Ajv keyword; Ajv's own text otherwise).
	 */
	private formatErrorMessage(error: ErrorObject): string {
		const field: string = error.instancePath.replace(/^\//, "").replace(/\//g, ".") || "root";
		const params = AjvErrorParamsSchema.parse(error.params);
		switch (error.keyword) {
			case "type": {
				return `Field '${field}' must be of type ${readAjvParam(params, "type")}`;
			}
			case "required": {
				return `Field '${readAjvParam(params, "missingProperty")}' is required`;
			}
			case "enum": {
				return `Field '${field}' must be one of: ${readAjvParam(params, "allowedValues", ", ")}`;
			}
			case "minLength": {
				return `Field '${field}' must be at least ${readAjvParam(params, "limit")} characters`;
			}
			case "maxLength": {
				return `Field '${field}' must be at most ${readAjvParam(params, "limit")} characters`;
			}
			case "minimum": {
				return `Field '${field}' must be at least ${readAjvParam(params, "limit")}`;
			}
			case "maximum": {
				return `Field '${field}' must be at most ${readAjvParam(params, "limit")}`;
			}
			case "pattern": {
				return `Field '${field}' does not match the required pattern`;
			}
			case "format": {
				return `Field '${field}' must be a valid ${readAjvParam(params, "format")}`;
			}
			case "additionalProperties": {
				return `Field '${field}' has unknown properties: ${readAjvParam(params, "additionalProperty")}`;
			}
			default: {
				// Ajv writes a message for every rule (its messages are on); a missing one reads as the generic failure.
				return string().catch(`Validation failed for field '${field}'`).parse(error.message);
			}
		}
	}

	/**
	 * Pre-compile a Zod schema into an Ajv validator.
	 * Call this at boot time to eliminate cold-start latency on the first request.
	 *
	 * **How to use:** `for (const schema of ROUTE_SCHEMAS) ZodValidationPipe.warmup(schema)`.
	 * **Where to use:** the API bootstrap (ajv-warmup).
	 * **Design:** static cache primer (shares the pipes' cache).
	 */
	public static warmup(schema: ZodV4.ZodType): void {
		compileSchema(schema, sharedAjv, sharedCache);
	}

	/**
	 * This pipe's compiled validator (compiled on first use, then cached).
	 *
	 * **Design:** private lazy accessor.
	 */
	private getValidator(): ValidateFunction {
		return compileSchema(this._schema, sharedAjv, sharedCache);
	}
}

/**
 * The one Ajv instance every pipe compiles with, matching zod v4's `toJSONSchema` output.
 * `removeAdditional` stays OFF so `.strict()` schemas (which emit `additionalProperties: false`)
 * REJECT unknown keys — matching the behavior of the Zod pipe this replaces.
 */
const sharedAjv: Ajv = new Ajv({ strict: false, allErrors: true, coerceTypes: true, useDefaults: true, removeAdditional: false });
/**
 * Compiled validators keyed by schema reference, shared by every pipe and by
 * {@link ZodValidationPipe.warmup}: a schema compiled once — at boot by the warmup
 * (ajv-warmup.ts) or by the first request that needs it — serves every later request.
 */
const sharedCache = new WeakMap<ZodV4.ZodType, ValidateFunction>();

/** Ajv's errors for a failed check (Ajv always lists at least one; none reads as an empty list). */
const AjvErrorsSchema = array(custom<ErrorObject>((value) => value instanceof Object)).catch([]);

/** An Ajv error's parameters (always an object; anything else reads as none). */
const AjvErrorParamsSchema = JsonRecordSchema.catch({});

/** One Ajv error parameter: a value (a limit, a property name), or a list of them (a nullable field's types, an enum's values). */
const AjvParamSchema = union([JsonPrimitiveSchema, array(JsonPrimitiveSchema)]).catch("unknown");

/**
 * One parameter of an Ajv error as text; a list's entries are joined with `separator`.
 *
 * **Design:** private zod-guarded reader.
 */
function readAjvParam(params: Record<string, JsonValue>, key: string, separator = " or "): string {
	return [AjvParamSchema.parse(params[key])]
		.flat()
		.map((entry): string => String(entry))
		.join(separator);
}

const ajvWithFormats = new WeakSet<Ajv>();

/**
 * Every JSON Schema `format` the `apiContract` schemas emit (Zod v4
 * `toJSONSchema`), mapped to the Zod schema that DEFINES it — so the Ajv check
 * is exactly as strict as the Zod rule, never a second definition.
 *
 * Ajv runs with `strict: false`, which merely WARNS about an unknown format and
 * then skips the check — a request would validate more loosely than its schema.
 * `zod-validation.pipe.spec.ts` therefore fails the build when a contract
 * emits a format missing here: add it (with the Zod schema behind it).
 *
 * `z.url({ protocol })` emits plain `uri` (the protocol rule has no JSON Schema
 * form): a schema that needs it must use the pipe's `zod` engine.
 */
export const AJV_STRING_FORMATS = {
	email: email(),
	uuid: uuid("Invalid UUID format"),
	uri: url(),
} satisfies Readonly<Record<string, ZodV4.ZodType>>;

/**
 * Register {@link AJV_STRING_FORMATS} on an Ajv instance (once).
 *
 * **Design:** private idempotent setup (formats defined by zod: one definition).
 */
function registerAjvFormats(ajv: Ajv): void {
	if (ajvWithFormats.has(ajv)) {
		return;
	}
	for (const [format, schema] of Object.entries(AJV_STRING_FORMATS)) {
		ajv.addFormat(format, (value: JsonValue): boolean => schema.safeParse(value).success);
	}
	ajvWithFormats.add(ajv);
}

/**
 * Compile a Zod schema into an Ajv validator, caching the result.
 *
 * **Design:** private memoised compiler (weakly keyed by schema).
 */
function compileSchema(schema: ZodV4.ZodType, ajv: Ajv, cache: WeakMap<ZodV4.ZodType, ValidateFunction>): ValidateFunction {
	const cached: ValidateFunction | undefined = cache.get(schema);
	if (cached !== undefined) {
		return cached;
	}

	// The INPUT side: Ajv checks the request as it arrived, before Zod parses it. A transform (a browser's passkey
	// transports, unknown ones dropped) has no JSON Schema on its output side, and the output is not what arrives.
	const jsonSchema: JsonObject = JsonObjectSchema.parse(toJSONSchema(schema, { io: "input" }));
	// Nullable unions become type lists, so the coercing check never turns a `null` into `0` / `""` / `false`.
	const compiledSchema: JsonObject = JsonObjectSchema.parse(
		nullableAsTypeLists(Object.fromEntries(Object.entries(jsonSchema).filter(([key]: readonly [string, JsonValue]): boolean => key !== "$schema"))),
	);

	registerAjvFormats(ajv);

	const validator: ValidateFunction = ajv.compile(compiledSchema);
	cache.set(schema, validator);
	return validator;
}
