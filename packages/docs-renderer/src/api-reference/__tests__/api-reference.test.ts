import { describe, expect, it } from "vitest";

import { extractEndpointAccess, extractRateLimitPolicies } from "../endpoint-access";
import { ApiSamplesFileSchema, isCapturedSample, listEndpoints, OpenApiDocumentSchema, type Endpoint } from "../openapi";
import { pageForTags, REFERENCE_PAGES } from "../pages";
import { accessLines, API_REFERENCE_FIRST_PUBLISHED, contentTypeLine, endpointHeading, headingAnchor, renderApiReference } from "../render";
import { constraintNotes, resolveSchema, schemaRows, typeLabel } from "../schema-table";

const CONTROLLER = `
@ApiTags("Redemptions")
@SkipMutationIntent()
@Controller(apiPath("/integration/redemptions"))
export class RedemptionsController {
	public constructor(private readonly service: RedemptionService) {}

	@Public()
	@UseGuards(MerchantApiKeyGuard, PosRateLimitGuard)
	@Post("checkout")
	public checkout(
		@MerchantPos() pos: MerchantPosContext,
	): Promise<void> {
		return this.service.checkout(pos);
	}
}

@SuperAdminOnly()
@Controller(apiPath("/admin/roles"))
export class RolesController {
	@RequirePermission("UPDATE", "ROLE")
	@Throttle({ strict: { ttl: 60000, limit: 5 } })
	@RequirePermission("UPDATE", "USER", {
		resourceId: self(),
		description: "User can only change their own role",
	})
	@Patch(":id")
	public async update(): Promise<void> {}
}
`;

const DOCUMENT = OpenApiDocumentSchema.parse({
	paths: {
		"/api/v1/integration/redemptions/checkout": {
			post: {
				operationId: "RedemptionsController_checkout",
				summary: "POS checkout",
				description: "A reused key with another body is rejected (409 IDEMPOTENCY_KEY_REUSED).",
				tags: ["Redemptions"],
				parameters: [{ name: "X-Terminal-Id", in: "header", required: false, schema: { type: "string" } }],
				requestBody: {
					required: true,
					content: {
						"application/json": {
							schema: {
								type: "object",
								required: ["codes"],
								properties: {
									codes: { type: "array", minItems: 1, maxItems: 10, items: { type: "object", properties: { backupCode: { type: "string", pattern: "^[A-Z2-9]{8}$" } } } },
								},
							},
						},
					},
				},
				responses: {
					"201": {
						description: "Bill recorded",
						content: {
							"application/json": {
								schema: {
									type: "object",
									properties: {
										success: { type: "boolean" },
										data: { type: "object", required: ["saleId"], properties: { saleId: { type: "string", format: "uuid" } } },
										meta: { type: "object", properties: { correlationId: { type: "string" } } },
									},
								},
							},
						},
					},
					"4XX": { description: "Client error", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiErrorResponseDto" } } } },
				},
			},
		},
		"/api/v1/admin/roles/{id}": {
			patch: { operationId: "RolesController_update", tags: ["Roles"], responses: { "200": { description: "Updated" } } },
		},
	},
	components: { schemas: { ApiErrorResponseDto: { type: "object", properties: { success: { type: "boolean" } } } } },
});

const SAMPLES = ApiSamplesFileSchema.parse({
	capturedFrom: "pnpm db:seed (development scenario)",
	capturedAt: 1791072000000,
	samples: {
		RedemptionsController_checkout: {
			as: "machine client (no session)",
			request: { method: "POST", path: "/api/v1/integration/redemptions/checkout", headers: { "X-API-Key": "mk_live_seed" }, body: { codes: [{ backupCode: "ABCD2345" }] } },
			response: { status: 201, contentType: "application/json", body: { success: true, data: { saleId: "s-1" } } },
		},
		RolesController_update: { notCaptured: "Needs a second SuperAdmin." },
	},
});

/** A rate-limit-policy.ts in miniature: constants, an alias window, config-driven values, both trackers. */
const POLICY_SOURCE = `
export const LOGIN_ATTEMPT_LIMIT = 5;
export const ADMIN_SECURITY_MUTATION_LIMIT = 10;
const MS_PER_MINUTE = 60_000;
export const SECURITY_POLICY_WINDOW_MS = MS_PER_MINUTE;
export const WEBHOOK_WINDOW_MS = MS_PER_MINUTE;
export const RATE_LIMIT_POLICY = {
	get login(): RateLimitPolicy {
		return policy("LOGIN", "strict", "ip", LOGIN_ATTEMPT_LIMIT);
	},
	get authenticatedMutation(): RateLimitPolicy {
		return policy("AUTHENTICATED_MUTATION", "default", "principal", getApiConfig().rateLimits.throttleDefaultLimit);
	},
	get webhook(): RateLimitPolicy {
		// \`WEBHOOK_RATE_LIMIT_PER_MINUTE=0\` turns the webhook throttler off.
		return policy("WEBHOOK", "webhook", "ip", getApiConfig().email.webhookRateLimitPerMinute, WEBHOOK_WINDOW_MS);
	},
	get adminSecurityMutation(): RateLimitPolicy {
		return policy("ADMIN_SECURITY_MUTATION", "default", "principal", ADMIN_SECURITY_MUTATION_LIMIT, SECURITY_POLICY_WINDOW_MS);
	},
};
`;

const ACCESS = extractEndpointAccess([{ path: "apps/api/src/demo.controller.ts", source: CONTROLLER }], POLICY_SOURCE);

function endpoint(operationId: string): Endpoint {
	return endpointOf(DOCUMENT, operationId);
}

function endpointOf(document: typeof DOCUMENT, operationId: string): Endpoint {
	const found = listEndpoints(document).find((candidate) => candidate.operation.operationId === operationId);
	if (found === undefined) throw new Error(`fixture has no ${operationId}`);
	return found;
}

describe("extractEndpointAccess", () => {
	it("keys methods by Controller_method and merges class decorators", () => {
		expect([...ACCESS.keys()].sort()).toEqual(["RedemptionsController_checkout", "RolesController_update"]);
		const checkout = ACCESS.get("RedemptionsController_checkout");
		expect(checkout).toMatchObject({ isPublic: true, merchantApiKey: true, skipsMutationIntent: true, superAdminOnly: false });
	});

	it("reads permissions, multi-line policies and rate limits", () => {
		const update = ACCESS.get("RolesController_update");
		expect(update?.superAdminOnly).toBe(true);
		expect(update?.permissions).toEqual(["UPDATE:ROLE"]);
		expect(update?.policies).toEqual(["UPDATE:USER (own record only) — User can only change their own role"]);
		expect(update?.throttles).toEqual(["5 requests per 60 s per client IP (strict limiter)"]);
	});

	it("reads a named @RateLimit policy", () => {
		const access = extractEndpointAccess(
			[
				{
					path: "apps/api/src/demo.controller.ts",
					source: `
@Controller()
export class AuthController {
	@RateLimit(RATE_LIMIT_POLICY.login)
	@Post("/login")
	public login(): void {}
}
`,
				},
			],
			POLICY_SOURCE,
		);
		expect(access.get("AuthController_login")?.throttles).toEqual(["5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter)"]);
	});

	it("describes every named policy from the policy source: limits, windows, trackers and throttlers", () => {
		expect(Object.fromEntries(extractRateLimitPolicies(POLICY_SOURCE))).toEqual({
			login: "5 requests per `THROTTLE_TTL_MS` ms per client IP (strict limiter)",
			authenticatedMutation: "`THROTTLE_DEFAULT_LIMIT` requests per `THROTTLE_TTL_MS` ms per signed-in principal (default limiter)",
			webhook: "`WEBHOOK_RATE_LIMIT_PER_MINUTE` requests per 60 s per client IP (webhook limiter)",
			adminSecurityMutation: "10 requests per 60 s per signed-in principal (default limiter)",
		});
	});

	it("shows a policy's unknown constants and expression windows as written, and skips an alias of nothing", () => {
		const source = `
export const ALIAS_OF_NOTHING = MISSING_CONSTANT;
export const RATE_LIMIT_POLICY = {
	get odd(): RateLimitPolicy {
		return policy("ODD", "default", "ip", ALIAS_OF_NOTHING, windowMs());
	},
};
`;
		expect(Object.fromEntries(extractRateLimitPolicies(source))).toEqual({ odd: "`ALIAS_OF_NOTHING` requests per `windowMs()` ms per client IP (default limiter)" });
	});

	it("shows throttle values that are expressions as written, an unknown named policy as nothing, and a record policy without a description", () => {
		const access = extractEndpointAccess(
			[
				{
					path: "apps/api/src/demo.controller.ts",
					source: `
@Controller()
export class OddController {
	@Throttle({ strict: { ttl: WINDOW_MS, limit: LIMIT } })
	@RateLimit(RATE_LIMIT_POLICY.unknown)
	@RateLimit(somePolicy())
	@RequirePermission("UPDATE", "USER", { resourceId: self() })
	@Patch("/me")
	public update(): void {}
}
`,
				},
			],
			POLICY_SOURCE,
		);
		expect(access.get("OddController_update")).toMatchObject({
			throttles: ["`LIMIT` requests per `WINDOW_MS` ms per client IP (strict limiter)"],
			policies: ["UPDATE:USER (own record only)"],
			permissions: [],
		});
	});

	it("does not treat parameter decorators or the constructor as routes", () => {
		expect(ACCESS.has("RedemptionsController_constructor")).toBe(false);
	});
});

describe("schema tables", () => {
	const registry = DOCUMENT.components.schemas;

	it("labels types, formats, enums and nullability", () => {
		expect(typeLabel({ type: "string", format: "uuid" }, registry)).toBe("string (uuid)");
		expect(typeLabel({ enum: ["A", "B"] }, registry)).toBe('"A" | "B"');
		expect(typeLabel({ type: "integer", nullable: true }, registry)).toBe("integer | null");
		expect(typeLabel({ type: "array", items: { type: "string" } }, registry)).toBe("string[]");
		expect(typeLabel({ anyOf: [{ type: "string" }, { type: "number" }] }, registry)).toBe("string | number");
	});

	it("summarizes long enums", () => {
		const members = Array.from({ length: 12 }, (_, index) => `V${String(index)}`);
		expect(typeLabel({ enum: members }, registry)).toContain("(+2 more)");
	});

	it("lists constraints and hides the safe-integer bound", () => {
		expect(constraintNotes({ type: "string", minLength: 8, maxLength: 8, description: "Backup code" }, registry)).toBe("Backup code; exactly 8 characters");
		expect(constraintNotes({ type: "string", minLength: 1, maxLength: 64 }, registry)).toBe("length 1–64");
		expect(constraintNotes({ type: "string", minLength: 1 }, registry)).toBe("at least 1 characters");
		expect(constraintNotes({ type: "string", maxLength: 100 }, registry)).toBe("at most 100 characters");
		expect(constraintNotes({ type: "integer", minimum: 0, maximum: Number.MAX_SAFE_INTEGER }, registry)).toBe("");
		expect(constraintNotes({ type: "integer", minimum: 0, maximum: 100 }, registry)).toBe("range 0–100");
	});

	it("flattens nested objects and arrays into dotted rows", () => {
		const requestSchema = endpoint("RedemptionsController_checkout").operation.requestBody?.content["application/json"]?.schema;
		expect(requestSchema).toBeDefined();
		const rows = requestSchema === undefined ? [] : schemaRows(requestSchema, registry);
		expect(rows.map((row) => row.name)).toEqual(["codes", "codes[].backupCode"]);
		const [codesRow] = rows;
		expect(codesRow).toMatchObject({ required: true, notes: "1–10 items" });
	});

	it("resolves $ref against the component registry", () => {
		expect(resolveSchema({ $ref: "#/components/schemas/ApiErrorResponseDto" }, registry).properties).toHaveProperty("success");
	});

	it("keeps a $ref the registry does not have as it is", () => {
		expect(resolveSchema({ $ref: "#/components/schemas/Missing" }, registry)).toEqual({ $ref: "#/components/schemas/Missing" });
	});

	it("labels an array without items, an untyped object and an untyped value", () => {
		expect(typeLabel({ type: "array" }, registry)).toBe("any[]");
		expect(typeLabel({ properties: { a: { type: "string" } } }, registry)).toBe("object");
		expect(typeLabel({}, registry)).toBe("any JSON");
	});

	it("states an upper bound alone, and a lower one above zero beside the safe-integer bound", () => {
		expect(constraintNotes({ type: "integer", maximum: 9 }, registry)).toBe("range −∞–9");
		expect(constraintNotes({ type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER }, registry)).toBe("min 1");
		expect(constraintNotes({ type: "array", maxItems: 3 }, registry)).toBe("0–3 items");
	});

	it("merges the parts of an allOf, whether or not a part lists required fields", () => {
		const rows = schemaRows(
			{
				allOf: [
					{ type: "object", properties: { a: { type: "string" } } },
					{ type: "object", required: ["b"], properties: { b: { type: "integer" } } },
				],
			},
			registry,
		);

		expect(rows.map((row) => [row.name, row.required])).toEqual([
			["a", false],
			["b", true],
		]);
	});
});

describe("renderApiReference", () => {
	it("builds GitHub-compatible anchors", () => {
		expect(headingAnchor(endpointHeading(endpoint("RolesController_update")))).toBe("patch-apiv1adminrolesid");
	});

	it("describes the credential each endpoint needs", () => {
		const [credentialLine] = accessLines(endpoint("RedemptionsController_checkout"), ACCESS.get("RedemptionsController_checkout"));
		expect(credentialLine).toContain("Merchant API key");
		expect(accessLines(endpoint("RolesController_update"), ACCESS.get("RolesController_update")).join("\n")).toContain("SuperAdmin only");
	});

	it("renders an index plus one page per reference page", () => {
		const files = renderApiReference({ document: DOCUMENT, access: ACCESS, samples: SAMPLES });
		expect([...files.keys()]).toEqual(["README.md", ...REFERENCE_PAGES.map((page) => `${page.slug}.md`)]);
		const pos = files.get("pos.md") ?? "";
		expect(pos).toContain("### POST /api/v1/integration/redemptions/checkout");
		expect(pos).toContain("| `codes[].backupCode` |");
		expect(pos).toContain("| `data.saleId` | string (uuid) | yes |");
		expect(pos).toContain("| 409 | `IDEMPOTENCY_KEY_REUSED` |");
		expect(pos).toContain('"backupCode": "ABCD2345"');
		expect(pos).toContain('category: "API reference"');
		expect(pos).toContain(`date: ${String(API_REFERENCE_FIRST_PUBLISHED)}`);
		expect(pos).toContain(`lastUpdated: ${String(SAMPLES.capturedAt)}`);
		expect(pos).toContain(`editedAt: ${String(SAMPLES.capturedAt)}`);
		expect(files.get("access-control.md")).toContain("No captured sample: Needs a second SuperAdmin.");
		expect(files.get("README.md")).toContain("[`/api/v1/admin/roles/{id}`](./access-control.md#patch-apiv1adminrolesid)");
	});

	it("lists every media type of a file download's success response", () => {
		const document = OpenApiDocumentSchema.parse({
			paths: {
				"/api/v1/redemptions/export": {
					get: {
						operationId: "RedemptionsController_checkout",
						tags: ["Redemptions"],
						responses: {
							"200": {
								description: "The report file",
								content: { "text/csv": { schema: { type: "string", format: "binary" } }, "application/pdf": { schema: { type: "string", format: "binary" } } },
							},
						},
					},
				},
			},
		});
		const pos = renderApiReference({ document, access: ACCESS, samples: SAMPLES }).get("pos.md") ?? "";
		expect(pos).toContain("**Response 200 OK** — The report file (`text/csv` · `application/pdf`)");
	});

	it("states every endpoint's content type: JSON unless the operation names another", () => {
		expect(contentTypeLine(endpoint("RedemptionsController_checkout"))).toBe(
			"Content type: accepts `application/json`; returns `application/json` (errors are always `application/json`)",
		);
		const files = renderApiReference({ document: DOCUMENT, access: ACCESS, samples: SAMPLES });
		expect(files.get("pos.md")).toContain("- Content type: accepts `application/json`; returns `application/json`");
		expect(files.get("pos.md")).toMatch(/\*\*Response 2\d\d [A-Za-z ]+\*\* \(`application\/json`\) — /u);
	});

	it("says a body-less endpoint takes no request body, and names a download's own types", () => {
		const document = OpenApiDocumentSchema.parse({
			paths: {
				"/api/v1/redemptions/export": {
					get: {
						operationId: "RedemptionsController_checkout",
						tags: ["Redemptions"],
						responses: { "200": { description: "The report file", content: { "text/csv": { schema: { type: "string", format: "binary" } } } } },
					},
				},
			},
		});
		const pos = renderApiReference({ document, access: ACCESS, samples: SAMPLES }).get("pos.md") ?? "";
		expect(pos).toContain("- Content type: no request body; returns `text/csv` (errors are always `application/json`)");
	});

	it("renders an envelope without meta, and an object without properties as one row", () => {
		const document = OpenApiDocumentSchema.parse({
			paths: {
				"/api/v1/redemptions/plain": {
					get: {
						operationId: "RedemptionsController_plain",
						tags: ["Redemptions"],
						responses: {
							"200": {
								description: "Plain",
								content: { "application/json": { schema: { type: "object", properties: { success: { type: "boolean" }, data: { type: "object" } } } } },
							},
						},
					},
				},
			},
		});
		const pos = renderApiReference({ document, access: ACCESS, samples: SAMPLES }).get("pos.md") ?? "";
		expect(pos).toContain("| `data` | object | yes |");
		expect(pos).not.toContain("`meta.");
	});

	it("renders an endpoint the controllers do not know, with every optional part of its page", () => {
		const document = OpenApiDocumentSchema.parse({
			paths: {
				"/api/v1/ghost/{id}": {
					get: {
						operationId: "Ghost_get",
						summary: "Fails with (404 NOT_FOUND) when missing.",
						tags: ["Redemptions"],
						parameters: [
							{ name: "id", in: "path", required: true },
							{ name: "q", in: "query", schema: { type: "string", description: "Search words" } },
							{ name: "page", in: "query", schema: { type: "integer" } },
						],
						responses: {
							"299": {
								description: "Odd success",
								content: {
									"application/json": {
										schema: {
											type: "object",
											properties: {
												success: { type: "boolean" },
												data: { type: "array", items: { type: "string" } },
												meta: { type: "object", properties: { cursor: { type: "string" } } },
											},
										},
									},
								},
							},
						},
					},
				},
				"/api/v1/ghost": {
					delete: { operationId: "Ghost_clear", tags: ["Redemptions"], responses: { "404": { description: "Nothing to clear" } } },
				},
			},
		});
		const samples = ApiSamplesFileSchema.parse({
			capturedFrom: "a test",
			capturedAt: 1791072000000,
			samples: {
				Ghost_get: {
					as: "anyone",
					note: "Answered in plain text.",
					request: { method: "GET", path: "/api/v1/ghost/1", headers: {} },
					response: { status: 299, contentType: "", body: "plain words" },
				},
			},
		});

		const pos = renderApiReference({ document, access: new Map(), samples }).get("pos.md") ?? "";

		expect(pos).toContain("- Not found in the controller sources");
		expect(pos).toContain("- Operation id `Ghost_get`\n");
		expect(pos).toContain("| `id` | path | string | yes |  |");
		expect(pos).toContain("| `q` | query | string | no | Search words |");
		expect(pos).toContain("| 404 | `NOT_FOUND` | Stated in the endpoint description. |");
		expect(pos).toContain("**Response 299** (`application/json`)");
		expect(pos).toContain("| `data` | string[] | yes |");
		expect(pos).toContain("| `meta.cursor` |");
		expect(pos).toContain("**Example** — called as anyone. Answered in plain text.");
		expect(pos).toContain("Response `299 `:");
		expect(pos).toContain("```text\nplain words\n```");
		expect(pos).toContain("No captured sample. Add this endpoint");
		expect(contentTypeLine(endpointOf(document, "Ghost_clear"))).toBe("Content type: no request body; returns `application/json` (errors are always `application/json`)");
	});

	it("lists every rule of a tenant route that a refresh cookie, an idempotency key and the system role guard", () => {
		const access = extractEndpointAccess(
			[
				{
					path: "apps/api/src/tenant.controller.ts",
					source: `
@Controller()
export class TenantController {
	@UseGuards(RefreshTokenGuard)
	@AdminAccessOnly()
	@AllowApiKeyAuth()
	@EmailVerified()
	@RequiresFullSession()
	@RlsBypass()
	@Idempotent()
	@Post("/x")
	public act(): void {}
}
`,
				},
			],
			POLICY_SOURCE,
		);
		const document = OpenApiDocumentSchema.parse({
			paths: { "/api/v1/tenants/{tenantSlug}/x": { post: { operationId: "TenantController_act", tags: ["Redemptions"], responses: {} } } },
		});

		const pos = renderApiReference({ document, access, samples: SAMPLES }).get("pos.md") ?? "";

		for (const expected of [
			"Refresh-token cookie",
			"Admin-panel access",
			"Tenant member",
			"INTEGRATION-scope",
			"verified email",
			"full session",
			"system operation",
			"Idempotent:",
			"X-Mutation-Intent",
		]) {
			expect(pos).toContain(expected);
		}
	});

	it("refuses an operation whose tag has no page", () => {
		const document = OpenApiDocumentSchema.parse({ paths: { "/x": { get: { operationId: "X_get", tags: ["Unmapped"], responses: {} } } } });
		expect(() => renderApiReference({ document, access: ACCESS, samples: SAMPLES })).toThrow(/No API reference page/);
	});
});

describe("pages and samples", () => {
	it("maps each tag to exactly one page", () => {
		const tags = REFERENCE_PAGES.flatMap((page) => page.tags);
		expect(new Set(tags).size).toBe(tags.length);
		expect(pageForTags(["Claims"])?.slug).toBe("customer-rewards");
		expect(pageForTags([])).toBeUndefined();
	});

	it("tells captured samples from documented gaps", () => {
		const captured = SAMPLES.samples.RedemptionsController_checkout;
		const missing = SAMPLES.samples.RolesController_update;
		expect(captured !== undefined && isCapturedSample(captured)).toBe(true);
		expect(missing !== undefined && isCapturedSample(missing)).toBe(false);
	});
});
