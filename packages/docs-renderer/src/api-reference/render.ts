import type { EndpointAccess } from "./endpoint-access";
import { z } from "zod";
import { isCapturedSample, listEndpoints, type ApiSamplesFile, type CapturedSample, type Endpoint, type JsonSchema, type OpenApiDocument, type Parameter } from "./openapi";
import { pageForTags, REFERENCE_PAGES, type ReferencePage } from "./pages";
import { resolveSchema, schemaRows, typeLabel, type FieldRow, type SchemaRegistry } from "./schema-table";

/**
 * Renders the API reference (`docs/technical/api-reference/*.md`) from three
 * generated inputs: the OpenAPI export, the controller decorators and the
 * captured seed samples. Pure: inputs in, `{ fileName → markdown }` out. The
 * reference test (`api-reference.artifact.test.ts`) compares the result with
 * the committed files, so a changed route, schema, guard or sample that is not
 * re-rendered fails `pnpm test`.
 */

export interface ApiReferenceInputs {
	readonly document: OpenApiDocument;
	readonly access: ReadonlyMap<string, EndpointAccess>;
	readonly samples: ApiSamplesFile;
}

/** Where each generated page's own cover is (`docs/images/covers/` mirrors the docs' paths): every page has its own. */
const COVER_FOLDER = "/images/covers/technical/api-reference";
const INDEX_PAGE = "README";

/**
 * The cover image path of one generated page.
 *
 * **Design:** one naming rule for every page's cover (DRY).
 */
function coverImageOf(pageFile: string): string {
	return `${COVER_FOLDER}/${pageFile}.webp`;
}
const GENERATED_NOTICE =
	"<!-- GENERATED FILE — do not edit. Source: docs/generated/openapi.json + apps/api controller decorators + docs/generated/api-samples.json. Regenerate: pnpm tools docs:api -->";
const HTTP_STATUS_TEXT: Readonly<Record<string, string>> = {
	"200": "OK",
	"201": "Created",
	"202": "Accepted",
	"204": "No Content",
	"400": "Bad Request",
	"401": "Unauthorized",
	"403": "Forbidden",
	"404": "Not Found",
	"409": "Conflict",
	"410": "Gone",
	"422": "Unprocessable Entity",
	"429": "Too Many Requests",
	"503": "Service Unavailable",
};
const SUCCESS_STATUS = /^2\d\d$/;
const JSON_MEDIA_TYPE = "application/json";
/** Envelope keys every JSON success response carries (documented once, on the index page). */
const ENVELOPE_META_KEYS: ReadonlySet<string> = new Set(["correlationId", "timestamp"]);
/** `409 IDEMPOTENCY_KEY_REUSED`-style status + code pairs quoted in operation descriptions. */
const STATUS_CODE_IN_TEXT = /\b(?<status>[45]\d\d) (?<code>[A-Z][A-Z0-9_]{2,})\b/g;
/** A JSON object request body (the only body shape that can carry a multipart marker key). */
const JSON_OBJECT_BODY_SCHEMA = z.record(z.string(), z.json());
/** A plain-text response body (rendered as `text`, not JSON). */
const TEXT_BODY_SCHEMA = z.string();
/** Separates a policy name from its explanation in an access description. */
const POLICY_DESCRIPTION_SEPARATOR = " — ";

/**
 * Same anchor rules as GitHub and the docs link checker (`scripts/check-links.ts`).
 *
 * **How to use:** `` `#${headingAnchor(endpointHeading(endpoint))}` ``.
 * **Where to use:** links to an endpoint's heading (index page, endpoint index).
 * **Design:** one anchor rule shared with the link checker, so generated links never break.
 */
export function headingAnchor(text: string): string {
	return text
		.toLowerCase()
		.replace(/[^\p{L}\p{N}\s_-]/gu, "")
		.replace(/ /g, "-")
		.replace(/^-+|-+$/g, "");
}

/**
 * An endpoint's heading text: `GET /api/v1/…`.
 *
 * **How to use:** `endpointHeading(endpoint)`.
 * **Where to use:** the endpoint's `###` heading and every link to it.
 * **Design:** one heading format (DRY between the heading and its anchors).
 */
export function endpointHeading(endpoint: Endpoint): string {
	return `${endpoint.method.toUpperCase()} ${endpoint.path}`;
}

/**
 * Escapes text for a Markdown table cell.
 *
 * **Design:** pure helper (pipes escaped, newlines folded).
 */
function cell(text: string): string {
	return text.replace(/\|/g, "\\|").replace(/\n+/g, " ").trim();
}

/**
 * Inline code, with backticks inside replaced so the span cannot break.
 *
 * **Design:** pure helper.
 */
function code(text: string): string {
	return `\`${text.replace(/`/g, "'")}\``;
}

/** When the API reference was first published (its first commit, 2026-10-04, UTC midnight): every page's `date`. */
export const API_REFERENCE_FIRST_PUBLISHED = 1791072000000;
const API_REFERENCE_CATEGORY = "API reference";

/**
 * A generated page's front matter and do-not-edit notice: published with the reference, updated and edited whenever
 * the samples are captured.
 *
 * **Design:** deterministic (dates come from the inputs, never the clock), so re-rendering unchanged inputs is a
 * no-op diff.
 */
function frontmatter(title: string, description: string, capturedAt: number, order: number, pageFile: string): string {
	return [
		"---",
		`title: ${JSON.stringify(title)}`,
		`description: ${JSON.stringify(description)}`,
		`order: ${String(order)}`,
		'author: "Generated from the OpenAPI export"',
		`category: ${JSON.stringify(API_REFERENCE_CATEGORY)}`,
		`date: ${String(API_REFERENCE_FIRST_PUBLISHED)}`,
		`lastUpdated: ${String(capturedAt)}`,
		`editedAt: ${String(capturedAt)}`,
		`coverImage: ${JSON.stringify(coverImageOf(pageFile))}`,
		'tags: ["api", "reference", "generated"]',
		"---",
		"",
		GENERATED_NOTICE,
		"",
	].join("\n");
}

/**
 * A schema's rows as a Markdown table (or "No fields.").
 *
 * **Design:** pure formatter.
 */
function fieldTable(rows: readonly FieldRow[]): string {
	if (rows.length === 0) return "_No fields._\n";
	const lines = ["| Field | Type | Required | Notes |", "| --- | --- | --- | --- |"];
	for (const row of rows) {
		lines.push(`| ${code(row.name)} | ${cell(row.type)} | ${row.required ? "yes" : "no"} | ${cell(row.notes)} |`);
	}
	return `${lines.join("\n")}\n`;
}

/**
 * An operation's parameters as a Markdown table (name, location, type, required, notes).
 *
 * **Design:** pure formatter; types resolved through the shared schema registry.
 */
function parameterTable(parameters: readonly Parameter[], registry: SchemaRegistry): string {
	const lines = ["| Name | In | Type | Required | Notes |", "| --- | --- | --- | --- | --- |"];
	for (const parameter of parameters) {
		const type = parameter.schema === undefined ? "string" : typeLabel(parameter.schema, registry);
		const notes = parameter.description ?? (parameter.schema === undefined ? "" : (resolveSchema(parameter.schema, registry).description ?? ""));
		lines.push(`| ${code(parameter.name)} | ${parameter.in} | ${cell(type)} | ${parameter.required === true ? "yes" : "no"} | ${cell(notes)} |`);
	}
	return `${lines.join("\n")}\n`;
}

/**
 * Who may call the endpoint, as bullet points: the authentication, any role, permission or policy, tenant
 * membership, and extra requirements.
 *
 * **How to use:** `accessLines(endpoint, access.get(operationId)).map((line) => `- ${line}`)`.
 * **Where to use:** each endpoint's section; tests.
 * **Design:** derived from the extracted decorators (the code is the source of truth).
 */
export function accessLines(endpoint: Endpoint, access: EndpointAccess | undefined): readonly string[] {
	if (access === undefined) return ["Not found in the controller sources — check the controller decorators."];
	const lines: string[] = [];
	if (access.merchantApiKey) {
		lines.push("**Merchant API key** — `X-API-Key: mk_live_…` (or `Authorization: Bearer mk_live_…`). No cookie, no session.");
	} else if (access.refreshToken) {
		lines.push("**Refresh-token cookie** — sent automatically by the browser after login.");
	} else if (access.isPublic) {
		lines.push("**Public** — no session required.");
	} else {
		lines.push(
			"**Signed-in session** — the httpOnly cookies from `POST /api/v1/auth/login` (send `X-Client-Type: web | admin | merchant`) or `Authorization: Bearer <access token>`.",
		);
	}
	if (access.superAdminOnly) lines.push("**SuperAdmin only.**");
	if (access.adminAccessOnly) lines.push("**Admin-panel access** (SuperAdmin or the `ADMIN_DASHBOARD` permission).");
	for (const permission of access.permissions) lines.push(`**Permission** ${code(permission)}.`);
	for (const policy of access.policies) {
		// The name in code, then whatever explanation follows it (nothing when there is none).
		const policyName = policy.split(POLICY_DESCRIPTION_SEPARATOR, 1).join("");
		lines.push(`**Policy** ${code(policyName)}${policy.slice(policyName.length)}.`);
	}
	if (endpoint.path.includes("/tenants/{tenantSlug}") && !access.isPublic) {
		lines.push(
			"**Tenant member** — the caller's membership role and store scope are checked per call (merchant capabilities, see [authorization overview](../authorization/overview.md)).",
		);
	}
	if (access.allowsIntegrationKey) lines.push("Also accepts an **INTEGRATION-scope merchant API key**.");
	if (access.emailVerified) lines.push("Requires a **verified email address**.");
	if (access.fullSession) lines.push("Requires a **full session** (email verified and, where required, 2FA enrolled).");
	return lines;
}

/**
 * What else a caller must know: rate limits, idempotency, a system-operation bypass, the CSRF header.
 *
 * **Design:** derived from the extracted decorators.
 */
function behaviourLines(access: EndpointAccess | undefined, method: string): readonly string[] {
	if (access === undefined) return [];
	const lines: string[] = [];
	for (const throttle of access.throttles) lines.push(`Rate limit: ${throttle}.`);
	if (access.idempotent) lines.push("Idempotent: send an `Idempotency-Key` header; a retry with the same key replays the first response.");
	if (access.rlsBypass)
		lines.push("Runs as an allow-listed **system operation** (row-level security bypass, audited) — see [database security](../security/database-security.md).");
	if (method !== "get" && !access.skipsMutationIntent && !access.merchantApiKey && !access.isPublic) {
		lines.push("Browser calls must send `X-Mutation-Intent: same-origin` from an allowed origin (CSRF protection).");
	}
	return lines;
}

/**
 * Status + description of each declared error response, plus codes quoted in the description, plus the errors every
 * endpoint of its kind can answer (validation, session, key, permission, rate limit).
 *
 * **Design:** declared errors first, implied ones after — derived, never hand-listed per endpoint.
 */
function errorRows(endpoint: Endpoint, access: EndpointAccess | undefined): readonly string[] {
	const rows: string[] = [];
	for (const [status, response] of Object.entries(endpoint.operation.responses)) {
		if (SUCCESS_STATUS.test(status) || status === "4XX" || status === "5XX") continue;
		rows.push(`| ${status} | — | ${cell(response.description)} |`);
	}
	for (const match of `${endpoint.operation.summary ?? ""} ${endpoint.operation.description ?? ""}`.matchAll(STATUS_CODE_IN_TEXT)) {
		// Both groups always match with the pattern; `join` reads them as strings.
		rows.push(`| ${[match.groups?.status].join("")} | ${code([match.groups?.code].join(""))} | Stated in the endpoint description. |`);
	}
	const hasInput = endpoint.operation.parameters.length > 0 || endpoint.operation.requestBody !== undefined;
	if (hasInput) rows.push("| 400 | `VALIDATION_ERROR` | The path, query or body failed the shared zod schema; `error.details.issues` lists each field. |");
	const needsSession = access !== undefined && !access.isPublic;
	const needsKey = access?.merchantApiKey === true;
	if (needsSession) rows.push("| 401 | `ACCESS_TOKEN_MISSING`, `ACCESS_TOKEN_EXPIRED`, `TOKEN_VERSION_MISMATCH`, … | No valid session — sign in again or refresh. |");
	if (needsKey) rows.push("| 401 | `MERCHANT_API_KEY_REQUIRED`, `MERCHANT_API_KEY_INVALID` | Missing, unknown or revoked API key. |");
	if (needsSession && (access.superAdminOnly || access.permissions.length > 0 || access.policies.length > 0 || access.adminAccessOnly)) {
		rows.push("| 403 | `PERMISSION_DENIED`, `SUPER_ADMIN_REQUIRED`, … | The caller lacks the permission or role above. |");
	}
	rows.push("| 429 | `RATE_LIMITED` | Too many requests from this client; retry after `error.details.retryAfterSeconds`. |");
	return rows;
}

/** The documented success response of an operation. */
interface SuccessResponse {
	readonly status: string;
	readonly description: string;
	readonly schema: JsonSchema | undefined;
	readonly mediaType: string | undefined;
	/** Every media type the response may have (a file download lists one per format). */
	readonly mediaTypes: readonly string[];
}

/**
 * The tag an operation is filed under on its page: its first OpenAPI tag (see {@link pageForTags}).
 *
 * **Design:** same "first tag" rule as the page placement (consistent grouping).
 */
function pageTagOf(endpoint: Endpoint): string | undefined {
	const [tag] = endpoint.operation.tags;
	return tag;
}

/**
 * The first 2xx response of an operation, with its media types and (first) schema.
 *
 * **Design:** pure query over the operation.
 */
function successResponse(endpoint: Endpoint): SuccessResponse | undefined {
	const entry = Object.entries(endpoint.operation.responses).find(([status]) => SUCCESS_STATUS.test(status));
	if (entry === undefined) return undefined;
	const [status, response] = entry;
	const mediaTypes = Object.keys(response.content ?? {});
	const [mediaType] = mediaTypes;
	const schema = mediaType === undefined ? undefined : response.content?.[mediaType]?.schema;
	return { status, description: response.description, schema, mediaType, mediaTypes };
}

/**
 * Rows of the `data` part of a `{ success, data, meta }` envelope (and any list `meta` beyond the envelope's own).
 *
 * **Design:** documents the payload, not the envelope (described once on the index page).
 */
function responseRows(schema: JsonSchema, registry: SchemaRegistry): readonly FieldRow[] {
	const resolved = resolveSchema(schema, registry);
	const properties = resolved.properties;
	const data = properties?.data;
	if (properties?.success === undefined || data === undefined) {
		return schemaRows(resolved, registry);
	}
	const rows: FieldRow[] = [];
	const dataResolved = resolveSchema(data, registry);
	const dataRows = schemaRows(dataResolved, registry);
	if (dataRows.length === 0 || dataResolved.type === "array") {
		rows.push({ name: "data", type: typeLabel(dataResolved, registry), required: true, notes: dataResolved.description ?? "" });
	}
	rows.push(...dataRows.map((row) => ({ ...row, name: row.name.startsWith("[]") ? `data${row.name}` : `data.${row.name}` })));
	const meta = properties.meta;
	if (meta !== undefined) {
		for (const row of schemaRows(meta, registry)) {
			if (!ENVELOPE_META_KEYS.has(row.name)) rows.push({ ...row, name: `meta.${row.name}` });
		}
	}
	return rows;
}

/**
 * A captured request as an HTTP message (request line, headers, body).
 *
 * **Design:** pure formatter.
 */
function sampleRequest(sample: CapturedSample): string {
	const query = sample.request.query === undefined ? "" : `?${new URLSearchParams(sample.request.query).toString()}`;
	const lines = [`${sample.request.method} ${sample.request.path}${query}`];
	for (const [name, value] of Object.entries(sample.request.headers)) lines.push(`${name}: ${value}`);
	const body = sample.request.body;
	if (body !== undefined) {
		const bodyRecord = JSON_OBJECT_BODY_SCHEMA.safeParse(body);
		const isMultipart = bodyRecord.success && "multipart/form-data" in bodyRecord.data;
		lines.push(`Content-Type: ${isMultipart ? "multipart/form-data" : JSON_MEDIA_TYPE}`, "", JSON.stringify(body, null, 2));
	}
	return lines.join("\n");
}

/**
 * An endpoint's captured example (request and response), or a callout saying why there is none.
 *
 * **Design:** a missing sample is visible on the page (never silently absent).
 */
function renderSample(endpoint: Endpoint, inputs: ApiReferenceInputs): string {
	const sample = inputs.samples.samples[endpoint.operation.operationId];
	if (sample === undefined) {
		return "> [!WARNING]\n> No captured sample. Add this endpoint to `apps/docs/scripts/capture-api-samples.mjs` and re-run the capture.\n";
	}
	if (!isCapturedSample(sample)) {
		return `> [!NOTE]\n> No captured sample: ${sample.notCaptured}\n`;
	}
	const statusText = HTTP_STATUS_TEXT[String(sample.response.status)] ?? "";
	const parts = [`**Example** — called as ${sample.as}${sample.note === undefined ? "." : `. ${sample.note}`}`, "", "```http", sampleRequest(sample), "```", ""];
	parts.push(`Response \`${String(sample.response.status)} ${statusText}\`${sample.response.contentType.length > 0 ? ` (${sample.response.contentType})` : ""}:`, "");
	const body = sample.response.body;
	const textBody = TEXT_BODY_SCHEMA.safeParse(body);
	if (textBody.success) {
		parts.push("```text", textBody.data, "```", "");
	} else {
		parts.push("```json", JSON.stringify(body, null, 2), "```", "");
	}
	return parts.join("\n");
}

/**
 * What an endpoint accepts and returns. JSON unless the operation says
 * otherwise: the API reads and writes `application/json` everywhere (errors
 * included), so only a file upload or download names another type.
 *
 * **How to use:** `` `- ${contentTypeLine(endpoint)}` ``.
 * **Where to use:** each endpoint's section; tests.
 * **Design:** derived from the OpenAPI document (JSON as the stated default).
 */
export function contentTypeLine(endpoint: Endpoint): string {
	const requestTypes = Object.keys(endpoint.operation.requestBody?.content ?? {});
	const accepts = requestTypes.length === 0 ? "no request body" : `accepts ${requestTypes.map((mediaType) => code(mediaType)).join(" · ")}`;
	const responseTypes = successResponse(endpoint)?.mediaTypes ?? [];
	const returns = (responseTypes.length === 0 ? [JSON_MEDIA_TYPE] : responseTypes).map((mediaType) => code(mediaType)).join(" · ");
	return `Content type: ${accepts}; returns ${returns} (errors are always ${code(JSON_MEDIA_TYPE)})`;
}

/**
 * One endpoint's section: heading, summary, access and behaviour bullets, parameters, request body, response,
 * errors, example.
 *
 * **Design:** a Composite of the small renderers above (each SRP).
 */
function renderEndpoint(endpoint: Endpoint, inputs: ApiReferenceInputs): string {
	const registry: SchemaRegistry = inputs.document.components.schemas;
	const { operation } = endpoint;
	const access = inputs.access.get(operation.operationId);
	const parts: string[] = [`### ${endpointHeading(endpoint)}`, ""];
	if (operation.deprecated === true) parts.push("> [!WARNING]\n> Deprecated.", "");
	if (operation.summary !== undefined) parts.push(operation.summary, "");
	if (operation.description !== undefined) parts.push(operation.description, "");
	parts.push(...accessLines(endpoint, access).map((line) => `- ${line}`));
	parts.push(...behaviourLines(access, endpoint.method).map((line) => `- ${line}`));
	parts.push(`- ${contentTypeLine(endpoint)}`);
	parts.push(`- Operation id ${code(operation.operationId)}${access === undefined ? "" : ` · [source](../../../${access.sourceFile})`}`, "");

	const parameters = operation.parameters.filter((parameter) => parameter.in !== "cookie");
	if (parameters.length > 0) parts.push("**Parameters**", "", parameterTable(parameters, registry));

	const [requestMediaType] = Object.keys(operation.requestBody?.content ?? {});
	const requestSchema = requestMediaType === undefined ? undefined : operation.requestBody?.content[requestMediaType]?.schema;
	if (requestSchema !== undefined) {
		parts.push(
			// A schema was found under requestMediaType, so it is defined here.
			`**Request body** (${code([requestMediaType].join(""))}${operation.requestBody?.required === true ? ", required" : ""})`,
			"",
			fieldTable(schemaRows(requestSchema, registry)),
		);
	}

	const success = successResponse(endpoint);
	if (success !== undefined) {
		const label = `${success.status} ${HTTP_STATUS_TEXT[success.status] ?? ""}`.trim();
		if (success.schema !== undefined && success.mediaType === JSON_MEDIA_TYPE) {
			parts.push(`**Response ${label}** (${code(JSON_MEDIA_TYPE)}) — ${success.description}`, "", fieldTable(responseRows(success.schema, registry)));
		} else {
			const mediaTypes = success.mediaTypes.map((mediaType) => code(mediaType)).join(" · ");
			parts.push(`**Response ${label}** — ${success.description}${mediaTypes.length === 0 ? "" : ` (${mediaTypes})`}`, "");
		}
	}

	parts.push("**Errors** (standard envelope, branch on `error.code`)", "", "| Status | Code | When |", "| --- | --- | --- |", ...errorRows(endpoint, access), "");
	parts.push(renderSample(endpoint, inputs));
	return parts.join("\n");
}

/**
 * Every endpoint grouped by its page (pages in `REFERENCE_PAGES` order); throws for an endpoint no page takes,
 * naming the file to change.
 *
 * **Design:** fail generation rather than drop an endpoint from the reference.
 */
function endpointsByPage(inputs: ApiReferenceInputs): ReadonlyMap<ReferencePage, readonly Endpoint[]> {
	const byPage = new Map<ReferencePage, Endpoint[]>(REFERENCE_PAGES.map((page) => [page, []]));
	for (const endpoint of listEndpoints(inputs.document)) {
		const page = pageForTags(endpoint.operation.tags);
		if (page === undefined) {
			throw new Error(
				`No API reference page for tag(s) [${endpoint.operation.tags.join(", ")}] of ${endpoint.operation.operationId} — add the tag to REFERENCE_PAGES (packages/docs-renderer/src/api-reference/pages.ts).`,
			);
		}
		byPage.get(page)?.push(endpoint);
	}
	return byPage;
}

/**
 * One reference page: front matter, intro and guide link, then each tag's endpoints.
 *
 * **Design:** pure renderer; blank-line runs collapsed for stable output.
 */
function renderPage(page: ReferencePage, endpoints: readonly Endpoint[], inputs: ApiReferenceInputs, order: number): string {
	const parts = [frontmatter(`API reference — ${page.title}`, page.description, inputs.samples.capturedAt, order, page.slug), `# API reference — ${page.title}`, ""];
	parts.push(
		page.description,
		"",
		`How these endpoints fit together: [${page.guide.label}](${page.guide.href}). Conventions shared by every endpoint (envelope, auth, errors, pagination): [API reference overview](./README.md).`,
		"",
	);
	for (const tag of page.tags) {
		const tagged = endpoints.filter((endpoint) => pageTagOf(endpoint) === tag);
		if (tagged.length === 0) continue;
		parts.push(`## ${tag}`, "");
		for (const endpoint of tagged) parts.push(renderEndpoint(endpoint, inputs));
	}
	return `${parts
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trimEnd()}\n`;
}

/**
 * The reference's index page: totals, conventions, the page table, and every endpoint linked to its heading.
 *
 * **Design:** pure renderer; counts derived from the inputs.
 */
function renderIndex(byPage: ReadonlyMap<ReferencePage, readonly Endpoint[]>, inputs: ApiReferenceInputs): string {
	const total = [...byPage.values()].reduce((sum, endpoints) => sum + endpoints.length, 0);
	const captured = Object.values(inputs.samples.samples).filter((sample) => isCapturedSample(sample)).length;
	const parts = [
		frontmatter(
			"API reference",
			`Every endpoint of the API (${String(total)} operations), generated from the OpenAPI export with real seed-data samples.`,
			inputs.samples.capturedAt,
			1,
			INDEX_PAGE,
		),
		"# API reference",
		"",
		`Every endpoint of \`apps/api\` — ${String(total)} operations, ${String(captured)} with a sample captured from a freshly seeded API (\`${inputs.samples.capturedFrom}\`). Read [API conventions](../api/README.md) first: the response envelope, authentication, the \`X-Client-Type\` and \`X-Mutation-Intent\` headers, errors and list queries apply to every endpoint below.`,
		"",
		`**Content type.** Every endpoint takes and returns ${code(JSON_MEDIA_TYPE)} unless its *Content type* line names another (a file upload, a download, a live stream). Errors are always ${code(JSON_MEDIA_TYPE)}.`,
		"",
		"> [!NOTE]",
		"> This folder is generated. Edit the controllers / zod contracts (or the capture script), then run `pnpm tools docs:api` — see [how the reference is generated](../api/README.md#how-the-reference-is-generated).",
		"",
		"## Pages",
		"",
		"| Page | Endpoints | Covers |",
		"| --- | --- | --- |",
	];
	for (const [page, endpoints] of byPage) {
		parts.push(`| [${page.title}](./${page.slug}.md) | ${String(endpoints.length)} | ${cell(page.description)} |`);
	}
	parts.push("", "## All endpoints", "", "| Method | Path | Summary |", "| --- | --- | --- |");
	for (const [page, endpoints] of byPage) {
		for (const endpoint of endpoints) {
			const anchor = headingAnchor(endpointHeading(endpoint));
			parts.push(`| ${endpoint.method.toUpperCase()} | [${code(endpoint.path)}](./${page.slug}.md#${anchor}) | ${cell(endpoint.operation.summary ?? "")} |`);
		}
	}
	return `${parts.join("\n")}\n`;
}

/**
 * Every generated file: `README.md` (index) plus one page per {@link REFERENCE_PAGES} entry.
 *
 * **How to use:** `for (const [name, markdown] of renderApiReference(inputs)) await writeFile(…, markdown)`.
 * **Where to use:** `pnpm tools docs:api` (writes) and the artifact test (compares).
 * **Design:** pure Facade over the page renderers — inputs in, files out, no I/O.
 */
export function renderApiReference(inputs: ApiReferenceInputs): ReadonlyMap<string, string> {
	const byPage = endpointsByPage(inputs);
	const files = new Map<string, string>([["README.md", renderIndex(byPage, inputs)]]);
	let order = 2;
	for (const [page, endpoints] of byPage) {
		files.set(`${page.slug}.md`, renderPage(page, endpoints, inputs, order));
		order += 1;
	}
	return files;
}
