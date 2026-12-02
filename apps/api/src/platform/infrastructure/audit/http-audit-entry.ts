// ============================================
// platform/infrastructure/audit/http-audit-entry.ts — what ONE global audit row contains
// ============================================
// Pure functions: request + request context (ADR 017) + outcome → the row
// written to `AuditLog`. Every free-form payload (route params, query,
// request body, response body) is redacted (secrets → `[REDACTED]`, personal
// data → masked) and size-capped BEFORE it leaves this file.

import { HttpStatus } from "@nestjs/common";
import {
	AUDIT_REQUEST_HEADER_NAME_MAX_LENGTH,
	AUDIT_REQUEST_HEADER_VALUE_MAX_LENGTH,
	AUDIT_REQUEST_HEADERS_MAX_COUNT,
	AUDIT_TRUNCATION_MARK,
	CLIENT_TYPE_HEADER,
	IDEMPOTENCY_KEY_HEADER,
	LOCATION_ID_HEADER,
	TENANT_ID_HEADER,
	isArrayValue,
	isJsonPrimitive,
	JsonValueSchema,
	type AuditAuthMethod,
	type AuditErrorDetail,
	type AuditOutcome,
	type AuditRequestHeaders,
	type CaughtValue,
	type DeviceType,
	type IpAddressScope,
	type JsonValue,
} from "@workspace/shared";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

import type { RequestContext } from "../context/request-context";
import { classifyIpAddress, type IpClassification, type IpVersion } from "../http/ip-classification";
import { UNAUDITED_PROBE_ROUTES } from "../http/probe-routes";
import { parseUserAgent, type ParsedUserAgent } from "../http/user-agent";
import { isSensitiveFieldName, REDACTED, redactSecrets, redactUrl } from "../nest-logging/redaction";
import { auditErrorDetail } from "./audit-error-detail";
import { AUDIT_PAYLOAD_MAX_BYTES, isEmailField, isPersonalDataField, PII_MASK } from "./audit-data-policy";
import { readFirstHeader } from "../utils/http-headers";
import { parsePreSerializationValue, serializePreSerializationValue, type PreSerializationPayload } from "../utils/serialize-pre-serialization-value";

/** Methods without a default 201: Nest answers every method but POST with 200. */
const POST_METHOD = "POST";

/** Column budgets (prisma/schema.prisma `AuditLog`). */
const AUDIT_METHOD_MAX_LENGTH = 10;
const AUDIT_PATH_MAX_LENGTH = 2_048;
const AUDIT_ENDPOINT_MAX_LENGTH = 512;
const AUDIT_IP_MAX_LENGTH = 64;
const AUDIT_USER_AGENT_MAX_LENGTH = 512;
const AUDIT_CLIENT_TYPE_MAX_LENGTH = 32;
const AUDIT_HTTP_VERSION_MAX_LENGTH = 8;
const AUDIT_HOST_MAX_LENGTH = 255;
const AUDIT_ORIGIN_MAX_LENGTH = 512;
const AUDIT_HEADER_MAX_LENGTH = 256;
const AUDIT_IDEMPOTENCY_KEY_MAX_LENGTH = 255;
const AUDIT_ID_MAX_LENGTH = 64;

/** Lowest status of a server fault — the failures whose stack is kept. */
const SERVER_ERROR_MIN_STATUS = 500;

/** The one header whose value is replaced by the names it carries: which cookies came, never what they hold. */
const COOKIE_HEADER = "cookie";

/** Largest value of a PostgreSQL INTEGER column. */
const POSTGRES_INTEGER_MAX = 2_147_483_647;

/** `Content-Length`: a non-negative integer that fits the `requestBytes` INTEGER column. */
const ContentLengthSchema = z.coerce.number().int().nonnegative().max(POSTGRES_INTEGER_MAX);

/** Endpoint recorded when Fastify matched no route (unknown path → 404). */
export const UNMATCHED_ENDPOINT = "(unmatched)";

const EmailSchema = z.email();

/** One complete audit row (mirrors the `AuditLog` model). */
export interface HttpAuditEntry {
	readonly correlationId: string;
	readonly traceId: string;
	readonly occurredAt: number;
	readonly completedAt: number;
	readonly method: string;
	readonly endpoint: string;
	readonly path: string;
	readonly outcome: AuditOutcome;
	readonly responseStatus: number;
	readonly errorCode: string | null;
	readonly actorUserId: string | null;
	readonly impersonatorUserId: string | null;
	readonly impersonationSessionId: string | null;
	readonly supportAccessGrantId: string | null;
	/** The device session (sign-in) the credential belongs to. */
	readonly sessionId: string | null;
	readonly authMethod: AuditAuthMethod | null;
	readonly apiKeyId: string | null;
	readonly terminalId: string | null;
	readonly tenantId: string | null;
	readonly locationId: string | null;
	/** `X-Tenant-Id` as the client sent it (unverified; `tenantId` is the verified one). */
	readonly claimedTenantId: string | null;
	/** `X-Location-Id` as the client sent it (unverified; `locationId` is the verified one). */
	readonly claimedLocationId: string | null;
	readonly ipAddress: string | null;
	readonly userAgent: string | null;
	readonly browserName: string | null;
	readonly browserVersion: string | null;
	readonly osName: string | null;
	readonly osVersion: string | null;
	readonly deviceType: DeviceType | null;
	readonly deviceModel: string | null;
	readonly ipVersion: IpVersion | null;
	readonly ipScope: IpAddressScope | null;
	readonly geoCountry: string | null;
	readonly geoRegion: string | null;
	readonly geoCity: string | null;
	readonly geoTimeZone: string | null;
	readonly clientType: string | null;
	readonly httpVersion: string | null;
	readonly host: string | null;
	readonly origin: string | null;
	readonly referer: string | null;
	readonly acceptLanguage: string | null;
	readonly requestContentType: string | null;
	readonly requestBytes: number | null;
	readonly idempotencyKey: string | null;
	readonly requestHeaders: AuditRequestHeaders | null;
	readonly requestParams: JsonValue | null;
	readonly requestBody: JsonValue | null;
	readonly responseBody: JsonValue | null;
	/** Why it failed, as the server saw it; `null` for a success. */
	readonly errorDetail: AuditErrorDetail | null;
	readonly systemOperations: readonly string[];
	/**
	 * NOT a column: who the actor's credential said they were when the request
	 * ran. The plain-text transaction log prints it so a reader sees a person;
	 * the table keeps the id only, and its viewer resolves the current name.
	 */
	readonly actorIdentity: AuditActorIdentity | null;
}

/** The actor as their credential named them (no name on a refresh token). */
export interface AuditActorIdentity {
	readonly email: string;
	readonly fullName: string | null;
}

/** How the request ended, as far as the audit row is concerned. */
export type HttpAuditOutcome =
	| { readonly outcome: "SUCCEEDED"; readonly status: number; readonly responseBody: PreSerializationPayload }
	| { readonly outcome: "FAILED"; readonly status: number; readonly errorCode: string; readonly responseBody: JsonValue; readonly cause: CaughtValue };

/**
 * True for every route whose requests must produce an audit row: ALL of them —
 * reads and unmatched paths included — except the automated health probes
 * (platform/infrastructure/http/probe-routes.ts). `routeTemplate` is `request.routeOptions.url`.
 */
export function isAuditedRoute(routeTemplate: string | undefined): boolean {
	return !UNAUDITED_PROBE_ROUTES.has(routeTemplate ?? UNMATCHED_ENDPOINT);
}

/** The default success status Nest uses when a route declares none (`@HttpCode`). */
export function defaultSuccessStatus(method: string): number {
	return method.toUpperCase() === POST_METHOD ? HttpStatus.CREATED : HttpStatus.OK;
}

function maskEmail(value: string): string {
	const at: number = value.lastIndexOf("@");
	return `${value.slice(0, 1)}***${value.slice(at)}`;
}

function maskPersonalData(value: JsonValue): JsonValue {
	if (isJsonPrimitive(value)) {
		return value;
	}
	if (isArrayValue(value)) {
		return value.map((item: JsonValue): JsonValue => maskPersonalData(item));
	}
	const entries: [string, JsonValue][] = Object.entries(value).flatMap(([key, child]): [string, JsonValue][] => {
		if (!isPersonalDataField(key) || child === null) {
			return [[key, maskPersonalData(child)]];
		}
		const email = isEmailField(key) ? EmailSchema.safeParse(child) : undefined;
		return [[key, email?.success === true ? maskEmail(email.data) : PII_MASK]];
	});
	return Object.fromEntries(entries);
}

/**
 * Redact secrets, mask personal data and cap the size of one audit payload.
 * `null` stays `null` (column NULL); an oversized payload is replaced by a
 * `{ truncated, originalBytes }` marker rather than cut mid-structure.
 */
export function toAuditPayload(value: JsonValue | null): JsonValue | null {
	if (value === null) {
		return null;
	}
	const redacted: JsonValue = JsonValueSchema.parse(maskPersonalData(JsonValueSchema.parse(redactSecrets(value))));
	const bytes: number = Buffer.byteLength(JSON.stringify(redacted), "utf8");
	if (bytes > AUDIT_PAYLOAD_MAX_BYTES) {
		return { truncated: true, originalBytes: bytes };
	}
	return redacted;
}

/** A handler result / parsed body in its wire (JSON) form; `null` when it has none. */
export function toWireJson(value: PreSerializationPayload): JsonValue | null {
	if (value === undefined) {
		return null;
	}
	const preSerialized = parsePreSerializationValue(value);
	if (preSerialized === null) {
		return null;
	}
	const json = JsonValueSchema.safeParse(serializePreSerializationValue(preSerialized));
	return json.success ? json.data : null;
}

/** `application/json` or a `+json` structured syntax suffix. */
const JSON_MEDIA_TYPE = /^application\/(?:[a-z0-9.+-]+\+)?json$/;

/** The request body as stored: JSON → redacted JSON; anything else → a marker naming its content type. */
function requestBodyPayload(request: FastifyRequest): JsonValue | null {
	if (request.body === undefined || request.body === null) {
		return null;
	}
	const contentType: string | null = readFirstHeader(request.headers["content-type"]) ?? null;
	const [rawMediaType] = contentType?.split(";") ?? [];
	const mediaType: string | undefined = rawMediaType?.trim().toLowerCase();
	const json = mediaType !== undefined && JSON_MEDIA_TYPE.test(mediaType) ? JsonValueSchema.safeParse(request.body) : undefined;
	if (json?.success === true) {
		return toAuditPayload(json.data);
	}
	// Only JSON is field-redactable: free text / form / multipart bodies could carry secrets in any shape.
	return { omitted: "non-JSON body", contentType };
}

function requestParamsPayload(request: FastifyRequest): JsonValue | null {
	const params = JsonValueSchema.safeParse(request.params ?? {});
	const query = JsonValueSchema.safeParse(request.query ?? {});
	return toAuditPayload({ params: params.success ? params.data : null, query: query.success ? query.data : null });
}

function bounded(value: string | undefined, maxLength: number): string | null {
	return value === undefined ? null : value.slice(0, maxLength);
}

/** One request header (first value), bounded to its column. */
function header(request: FastifyRequest, name: string, maxLength: number): string | null {
	return bounded(readFirstHeader(request.headers[name.toLowerCase()]), maxLength);
}

/** One header value or its repeats, as a list. */
const HeaderValuesSchema = z.union([z.string().transform((value: string): string[] => [value]), z.array(z.string())]);

/** `value` cut to `maxLength`, ending with the truncation mark when it was cut. */
function cut(value: string, maxLength: number): string {
	return value.length <= maxLength ? value : `${value.slice(0, maxLength - AUDIT_TRUNCATION_MARK.length)}${AUDIT_TRUNCATION_MARK}`;
}

/** `a=1; b=2` → `[REDACTED] (a, b)`: which cookies were sent, never their values. */
function cookieNames(value: string): string {
	const names: string[] = value
		.split(";")
		.map((pair: string): string => {
			const [name = ""] = pair.split("=", 1);
			return name.trim();
		})
		.filter((name: string): boolean => name.length > 0);
	return names.length === 0 ? REDACTED : `${REDACTED} (${names.join(", ")})`;
}

/** One header as the request carried it: its lower-cased name and its value(s). */
type SentHeader = [name: string, raw: string | string[] | undefined];

/**
 * Every request header, as sent: names lower-cased and sorted, repeated values
 * joined with `, `, bounded to the shared contract. Credentials are
 * `[REDACTED]` (`Authorization`, `X-Api-Key`, anything the secret-field list
 * names); `Cookie` keeps the cookie names only.
 */
export function auditRequestHeaders(headers: FastifyRequest["headers"]): AuditRequestHeaders {
	// Each value travels with its own name: looking it up again by the lower-cased name would lose a header sent with
	// capitals by any caller that did not normalize names the way Node does.
	const sent: SentHeader[] = Object.entries(headers)
		.map(([name, raw]): SentHeader => [name.toLowerCase(), raw])
		.toSorted(([left]: SentHeader, [right]: SentHeader): number => left.localeCompare(right))
		.slice(0, AUDIT_REQUEST_HEADERS_MAX_COUNT);
	const entries: [string, string][] = sent.flatMap(([name, raw]: SentHeader): [string, string][] => {
		if (raw === undefined) {
			return [];
		}
		const value: string = HeaderValuesSchema.parse(raw).join(", ");
		const stored: string = name === COOKIE_HEADER ? cookieNames(value) : isSensitiveFieldName(name) ? REDACTED : value;
		return [[cut(name, AUDIT_REQUEST_HEADER_NAME_MAX_LENGTH), cut(stored, AUDIT_REQUEST_HEADER_VALUE_MAX_LENGTH)]];
	});
	return Object.fromEntries(entries);
}

/** The declared body size, or `null` when the header is absent or not a valid byte count. */
function requestBytes(request: FastifyRequest): number | null {
	const parsed = ContentLengthSchema.safeParse(readFirstHeader(request.headers["content-length"]));
	return parsed.success ? parsed.data : null;
}

/** The device fields of an entry, parsed from the (bounded) User-Agent; all `null` when there is none. */
export function auditDeviceFields(userAgent: string | null): Pick<HttpAuditEntry, "browserName" | "browserVersion" | "osName" | "osVersion" | "deviceType" | "deviceModel"> {
	if (userAgent === null) {
		return { browserName: null, browserVersion: null, osName: null, osVersion: null, deviceType: null, deviceModel: null };
	}
	const parsed: ParsedUserAgent = parseUserAgent(userAgent);
	return {
		browserName: parsed.browserName,
		browserVersion: parsed.browserVersion,
		osName: parsed.osName,
		osVersion: parsed.osVersion,
		deviceType: parsed.deviceType,
		deviceModel: parsed.deviceModel,
	};
}

/** Version and scope of the client address; `null`s when there is none or it is not an IP. */
export function auditNetworkFields(ipAddress: string | null): Pick<HttpAuditEntry, "ipVersion" | "ipScope"> {
	const classified: IpClassification | null = ipAddress === null ? null : classifyIpAddress(ipAddress);
	return { ipVersion: classified?.version ?? null, ipScope: classified?.scope ?? null };
}

/** Where the CDN edge located the client (trusted proxies only — RequestContextMiddleware). */
function geoOf(context: RequestContext): Pick<HttpAuditEntry, "geoCountry" | "geoRegion" | "geoCity" | "geoTimeZone"> {
	const location = context.edgeLocation;
	return { geoCountry: location?.country ?? null, geoRegion: location?.region ?? null, geoCity: location?.city ?? null, geoTimeZone: location?.timeZone ?? null };
}

/** How the caller authenticated: the user principal's credential, else the API key, else anonymous. */
function authMethodOf(context: RequestContext): AuditAuthMethod | null {
	if (context.principal !== undefined) {
		return context.principal.authMethod;
	}
	return context.apiKey === undefined ? null : "API_KEY";
}

/** `Referer` with sensitive query parameters redacted, exactly like `path`. */
function refererOf(request: FastifyRequest): string | null {
	const referer: string | undefined = readFirstHeader(request.headers.referer);
	return referer === undefined ? null : redactUrl(referer).slice(0, AUDIT_PATH_MAX_LENGTH);
}

/** The actor's identity as their credential carried it; `null` without a user principal. */
function identityOf(context: RequestContext): AuditActorIdentity | null {
	const identity = context.principal?.identity;
	return identity === undefined ? null : { email: identity.email, fullName: identity.fullName ?? null };
}

/**
 * Build the complete audit row. Actor, impersonator, API key and tenant are
 * read from the request context, so they are exactly what authentication and
 * the authorization guard verified — never raw client headers.
 */
export function buildHttpAuditEntry(request: FastifyRequest, context: RequestContext, outcome: HttpAuditOutcome, completedAt: number): HttpAuditEntry {
	const ipAddress: string | null = bounded(context.ip, AUDIT_IP_MAX_LENGTH);
	const userAgent: string | null = bounded(context.userAgent, AUDIT_USER_AGENT_MAX_LENGTH);
	const responseBody: JsonValue | null = outcome.outcome === "SUCCEEDED" ? toAuditPayload(toWireJson(outcome.responseBody)) : toAuditPayload(outcome.responseBody);
	return {
		correlationId: context.correlationId,
		traceId: context.traceId,
		occurredAt: context.receivedAtEpochMs,
		completedAt,
		method: request.method.toUpperCase().slice(0, AUDIT_METHOD_MAX_LENGTH),
		endpoint: (request.routeOptions.url ?? UNMATCHED_ENDPOINT).slice(0, AUDIT_ENDPOINT_MAX_LENGTH),
		path: redactUrl(request.url).slice(0, AUDIT_PATH_MAX_LENGTH),
		outcome: outcome.outcome,
		responseStatus: outcome.status,
		errorCode: outcome.outcome === "FAILED" ? outcome.errorCode : null,
		actorUserId: context.principal?.userId ?? null,
		impersonatorUserId: context.principal?.impersonatorId ?? null,
		impersonationSessionId: context.principal?.impersonationSessionId ?? null,
		supportAccessGrantId: context.supportAccessGrantId ?? null,
		sessionId: bounded(context.principal?.sessionId, AUDIT_ID_MAX_LENGTH),
		authMethod: authMethodOf(context),
		apiKeyId: context.apiKey?.apiKeyId ?? null,
		terminalId: context.apiKey?.terminalId ?? null,
		tenantId: context.tenant.tenantId ?? context.apiKey?.tenantId ?? null,
		locationId: context.tenant.locationId ?? null,
		claimedTenantId: header(request, TENANT_ID_HEADER, AUDIT_ID_MAX_LENGTH),
		claimedLocationId: header(request, LOCATION_ID_HEADER, AUDIT_ID_MAX_LENGTH),
		ipAddress,
		userAgent,
		...auditDeviceFields(userAgent),
		...auditNetworkFields(ipAddress),
		...geoOf(context),
		clientType: header(request, CLIENT_TYPE_HEADER, AUDIT_CLIENT_TYPE_MAX_LENGTH),
		httpVersion: bounded(request.raw.httpVersion, AUDIT_HTTP_VERSION_MAX_LENGTH),
		host: header(request, "host", AUDIT_HOST_MAX_LENGTH),
		origin: header(request, "origin", AUDIT_ORIGIN_MAX_LENGTH),
		referer: refererOf(request),
		acceptLanguage: header(request, "accept-language", AUDIT_HEADER_MAX_LENGTH),
		requestContentType: header(request, "content-type", AUDIT_HEADER_MAX_LENGTH),
		requestBytes: requestBytes(request),
		idempotencyKey: header(request, IDEMPOTENCY_KEY_HEADER, AUDIT_IDEMPOTENCY_KEY_MAX_LENGTH),
		requestHeaders: auditRequestHeaders(request.headers),
		requestParams: requestParamsPayload(request),
		requestBody: requestBodyPayload(request),
		responseBody,
		errorDetail:
			outcome.outcome === "FAILED" ? auditErrorDetail(outcome.cause, { withStack: outcome.status >= SERVER_ERROR_MIN_STATUS, workingDirectory: process.cwd() }) : null,
		systemOperations: [...context.systemOperations],
		actorIdentity: identityOf(context),
	};
}
