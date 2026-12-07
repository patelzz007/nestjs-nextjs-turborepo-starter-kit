// ============================================
// errors.ts - typed API errors (standard error envelope, ADR 016)
// ============================================
// The API answers every failure with the envelope
// `{ success: false, error: { code, message, details? }, meta: { correlationId, timestamp } }`.
// `readErrorPayload` turns a non-2xx body into an `ApiError` (or the raw text
// for a non-JSON body); a 426 becomes the dedicated `UpgradeRequiredError`
// (ADR 033), which the mobile app turns into its blocking update screen.

import {
	ApiErrorBodySchema,
	ApiErrorResponseSchema,
	JsonValueSchema,
	type ApiErrorBody,
	type ApiErrorDetails,
	type ApiErrorResponse,
	type JsonValue,
} from "@workspace/shared";

export type { ApiErrorBody };

/** The flat error body (`{ message, error?, statusCode? }`), under the name this package has always exported. */
export const ApiErrorSchema: typeof ApiErrorBodySchema = ApiErrorBodySchema;

/** HTTP status of a request the API refuses because the app build is too old (ADR 033). */
export const HTTP_UPGRADE_REQUIRED_STATUS = 426;

/** Envelope-only fields carried alongside the flattened {@link ApiErrorBody}. */
export interface ApiErrorExtras {
	readonly details?: ApiErrorDetails | undefined;
	readonly correlationId?: string | undefined;
}

/**
 * A failed API call. The API answers every error with the envelope
 * `{ success: false, error: { code, message, details? }, meta: { correlationId, timestamp } }`
 * (docs/technical/api/errors.md); this class flattens it so existing UI code keeps
 * working unchanged:
 *
 * - `error` / `code` — the stable machine code (`"INVALID_CREDENTIALS"`)
 * - `statusCode` — the HTTP status of the response
 * - `details`, `correlationId` — the rest of the envelope (quote the id in support tickets)
 *
 * **How to use:** `if (error instanceof ApiError && error.code === "INVALID_CREDENTIALS") …`.
 * **Where to use:** every caller of the API client (it is what a failed call rejects with).
 * **Design:** a typed error hierarchy (`UpgradeRequiredError` extends it — LSP: code that knows only `ApiError` still
 * works); it implements the shared `ApiErrorBody` contract.
 */
export class ApiError extends Error implements ApiErrorBody {
	/** Machine code — kept under its historical name; same value as {@link code}. */
	public readonly error?: string | undefined;
	public readonly code?: string | undefined;
	public readonly statusCode?: number | undefined;
	public readonly details?: ApiErrorDetails | undefined;
	public readonly correlationId?: string | undefined;

	/**
	 * @param body the flat error (message, code, status)
	 * @param extras the envelope's details and correlation id
	 *
	 * **How to use:** prefer {@link ApiError.fromEnvelope}; build directly for a legacy flat body.
	 * **Where to use:** this module and tests.
	 * **Design:** `error` and `code` carry the same value (backward-compatible field names).
	 */
	public constructor(body: ApiErrorBody, extras: ApiErrorExtras = {}) {
		super(body.message);
		this.name = "ApiError";
		this.error = body.error;
		this.code = body.error;
		this.statusCode = body.statusCode;
		this.details = extras.details;
		this.correlationId = extras.correlationId;
	}

	/**
	 * Build from the API's standard error envelope plus the HTTP status it arrived with.
	 *
	 * **How to use:** `ApiError.fromEnvelope(envelope, response.status)`.
	 * **Where to use:** {@link readErrorPayload}; tests.
	 * **Design:** a named constructor (Factory Method) that flattens the envelope in one place.
	 */
	public static fromEnvelope(envelope: ApiErrorResponse, httpStatus: number): ApiError {
		return new ApiError(
			{ message: envelope.error.message, error: envelope.error.code, statusCode: httpStatus },
			{ details: envelope.error.details, correlationId: envelope.meta.correlationId },
		);
	}
}

/**
 * The API refused the request with **426 Upgrade Required**: this build of the
 * mobile app is older than the minimum supported app version (ADR 033). It is
 * never refreshed or retried; the app shows its blocking update screen. It is
 * an {@link ApiError}, so code that only knows `ApiError` still reads its
 * code, status and correlation id.
 *
 * **How to use:** `if (error instanceof UpgradeRequiredError) showUpdateScreen()`.
 * **Where to use:** the mobile app's error boundary / query error handler.
 * **Design:** a subtype of {@link ApiError} (LSP), so the 426 is distinguishable by type, not by status checks.
 */
export class UpgradeRequiredError extends ApiError {
	/**
	 * @param body the flat error
	 * @param extras the envelope's details and correlation id
	 *
	 * **How to use:** prefer {@link UpgradeRequiredError.fromApiError}.
	 * **Where to use:** this module.
	 * **Design:** only the name differs from the parent's constructor.
	 */
	public constructor(body: ApiErrorBody, extras: ApiErrorExtras = {}) {
		super(body, extras);
		this.name = "UpgradeRequiredError";
	}

	/**
	 * Re-types an already flattened 426 {@link ApiError}, keeping every field.
	 *
	 * **How to use:** `UpgradeRequiredError.fromApiError(apiError)`.
	 * **Where to use:** {@link readErrorPayload}.
	 * **Design:** a named constructor (Factory Method); the status defaults to 426.
	 */
	public static fromApiError(error: ApiError): UpgradeRequiredError {
		return new UpgradeRequiredError(
			{ message: error.message, error: error.error, statusCode: error.statusCode ?? HTTP_UPGRADE_REQUIRED_STATUS },
			{ details: error.details, correlationId: error.correlationId },
		);
	}
}

/**
 * A request answered 401 and the silent refresh could not run right now (the
 * API was unreachable, answered 5xx, or the refresh is in its cooldown). The
 * session may well be alive, so it is NOT ended: only this request fails, and
 * the next one tries again. The failure keeps the 401 it arrived with.
 *
 * **How to use:** `if (error instanceof SessionRefreshUnavailableError) showRetry()` (never sign the user out).
 * **Where to use:** the token transport throws it; the apps' error UI reads it.
 * **Design:** a named error that keeps "could not refresh now" apart from "the session is dead".
 */
export class SessionRefreshUnavailableError extends Error {
	/**
	 * **How to use:** `new SessionRefreshUnavailableError()`.
	 * **Where to use:** the session-refresh pipeline.
	 * **Design:** a fixed, user-safe message.
	 */
	public constructor() {
		super("The session could not be refreshed right now. Please try again.");
		this.name = "SessionRefreshUnavailableError";
	}
}

/** What a failed call carries: an `Error` (usually an {@link ApiError}) or the raw response text. */
export type ApiErrorPayload = Error | string;

const SESSION_DEAD_ERROR_CODES: readonly string[] = ["TOKEN_VERSION_MISMATCH", "SESSION_REVOKED", "REFRESH_TOKEN_REVOKED", "TOKEN_THEFT_DETECTED"];

/**
 * A 401 whose code says the whole session was revoked (password change,
 * revocation, this device signed out from another one — ADR 034, token theft) — refreshing cannot bring it back, so neither the
 * 401 pipeline nor the session check tries.
 *
 * **How to use:** `if (isDeadSessionError(error)) endSession()`.
 * **Where to use:** the refresh pipeline and the apps' session checks.
 * **Design:** a pure predicate over a fixed code list (one definition of "dead").
 */
export function isDeadSessionError(error: ApiErrorPayload): boolean {
	if (error instanceof ApiError && error.error !== undefined) {
		return SESSION_DEAD_ERROR_CODES.includes(error.error);
	}
	return false;
}

/** HTTP status of an answer about a resource that does not exist — or, by design, one the caller may not know about. */
export const HTTP_NOT_FOUND_STATUS = 404;

/**
 * Whether the API answered 404: the resource is not there for this caller (never a failure worth retrying).
 *
 * **How to use:** `retry: (count, error) => !isNotFoundError(error) && count < 3`.
 * **Where to use:** query retry policies and "not found" screens.
 * **Design:** a pure predicate (one definition of "not found").
 */
export function isNotFoundError(error: ApiErrorPayload): boolean {
	return error instanceof ApiError && error.statusCode === HTTP_NOT_FOUND_STATUS;
}

/**
 * Parse a non-2xx body: the standard error envelope first, then the legacy
 * flat `{ message, error?, statusCode? }` body (older API builds, proxies),
 * then raw text. `statusCode` always falls back to the real HTTP status. A 426
 * always comes back as an {@link UpgradeRequiredError}, whatever its body.
 *
 * **How to use:** `if (!response.ok) throw await readErrorPayload(response)` (wrap a string payload first).
 * **Where to use:** the request layer, for every non-2xx answer.
 * **Design:** a Zod boundary on the response body (rules/28), tolerant of older shapes (Postel's law).
 */
export async function readErrorPayload(response: Response): Promise<ApiErrorPayload> {
	const payload: ApiErrorPayload = await readErrorBody(response);
	return response.status === HTTP_UPGRADE_REQUIRED_STATUS ? toUpgradeRequiredError(payload) : payload;
}

/**
 * The body as an `ApiError` (envelope, then flat), an `Error` for an empty body, or the raw text.
 *
 * **Design:** ordered fallbacks, each validated by its schema.
 */
async function readErrorBody(response: Response): Promise<ApiErrorPayload> {
	const text: string = await response.text();
	if (text.length === 0) {
		return new Error(`Request failed (${String(response.status)})`);
	}
	try {
		const json: JsonValue = JsonValueSchema.parse(JSON.parse(text));
		const envelope = ApiErrorResponseSchema.safeParse(json);
		if (envelope.success) {
			return ApiError.fromEnvelope(envelope.data, response.status);
		}
		const flat = ApiErrorSchema.safeParse(json);
		if (flat.success) {
			return new ApiError({ ...flat.data, statusCode: flat.data.statusCode ?? response.status });
		}
	} catch {
		// Not JSON — fall through to raw text.
	}
	return text;
}

/**
 * Any 426 payload as an {@link UpgradeRequiredError} (keeping the API's fields when it sent an envelope).
 *
 * **Design:** normalises every payload shape to the one type the apps check.
 */
function toUpgradeRequiredError(payload: ApiErrorPayload): UpgradeRequiredError {
	if (payload instanceof ApiError) {
		return UpgradeRequiredError.fromApiError(payload);
	}
	const message: string = payload instanceof Error ? payload.message : payload;
	return new UpgradeRequiredError({ message, statusCode: HTTP_UPGRADE_REQUIRED_STATUS });
}
