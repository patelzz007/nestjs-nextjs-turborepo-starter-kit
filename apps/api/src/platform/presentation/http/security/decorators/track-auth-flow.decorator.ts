import { AuthFlowEventSchema, type ApiErrorCode, type AuthFlowEvent, type CaughtValue } from "@workspace/shared";

import { FlowTracking, FlowTrackingError, type FlowOutcome, type FlowRecorder, type TrackedFlowValue, type TrackFlowDecorator } from "@kit/identity";

import type { AuthFlowRecorder } from "../../../../application/ports/access-token.port";
import { mapCaughtError } from "../../errors/map-domain-error";

/** Any runtime value a decorated method can receive as an argument. */
export type AuthFlowMethodArg = TrackedFlowValue;

/** Host instance of a decorated method; `authEvents` is injected by Nest. */
interface AuthFlowHost {
	readonly authEvents?: AuthFlowRecorder;
}

export interface TrackAuthFlowOptions {
	/** The auth flow name — one of the `AuthFlowEvent` flows. */
	readonly flow: AuthFlowEvent["flow"];
	/**
	 * Optional: extract the client type from the method arguments.
	 * Defaults to `null` (not a client-type-specific flow).
	 */
	readonly clientType?: (...args: readonly AuthFlowMethodArg[]) => string | null | undefined;
}

/** Thrown when the tracking contract is violated — always a programming error (`@kit/identity`'s error). */
export const AuthFlowTrackingError = FlowTrackingError;

/**
 * Exception mapping used to derive the recorded error CODE. Internal error
 * text is never exposed — the event carries the stable code only.
 */
const ERROR_CODE_MAPPING_OPTIONS = { exposeInternalErrors: false } satisfies Parameters<typeof mapCaughtError>[1];

/**
 * Stable machine-readable code of a flow failure — the same code the global
 * exception filter sends to the client (`INVALID_CREDENTIALS`,
 * `UNAUTHORIZED`, `INTERNAL_ERROR`, …), never the human-readable message.
 *
 * **How to use:** `authFlowErrorCode(caught)`.
 * **Where to use:** the flow tracking below.
 * **Design:** Delegation to the one exception mapping (SRP: no second error table).
 */
export function authFlowErrorCode(caught: CaughtValue): ApiErrorCode {
	// A domain refusal carries its own stable code — the same one the global exception filter sends.
	return mapCaughtError(caught, ERROR_CODE_MAPPING_OPTIONS).code;
}

/**
 * The host's `authEvents` as the kit's recorder: each outcome validated into an `AuthFlowEvent` (outbox `auth.flow`).
 *
 * **Design:** Adapter — this product's recorder port shaped as the kit's `FlowRecorder` (DIP).
 */
function recorderOf(host: AuthFlowHost): FlowRecorder<AuthFlowEvent["flow"], ApiErrorCode> | undefined {
	const authEvents = host.authEvents;
	if (authEvents === undefined) {
		return undefined;
	}
	return {
		recordFlow: async (outcome: FlowOutcome<AuthFlowEvent["flow"], ApiErrorCode>): Promise<void> => {
			await authEvents.recordFlow(AuthFlowEventSchema.parse(outcome));
		},
	};
}

/** This product's tracked auth flows. */
const AUTH_FLOWS: FlowTracking<AuthFlowEvent["flow"], ApiErrorCode> = new FlowTracking<AuthFlowEvent["flow"], ApiErrorCode>({
	recorderOf,
	errorCodeOf: authFlowErrorCode,
	label: "TrackAuthFlow",
});

/**
 * Names the user the current `@TrackAuthFlow` method acts on. Call it as soon
 * as the method has resolved the user (also before throwing a failure that
 * concerns a known user). Calling it outside a tracked method is a bug and
 * throws, so a mis-wired call can never silently record nothing.
 *
 * **How to use:** `identifyAuthFlowSubject(user.id)`.
 * **Where to use:** inside a `@TrackAuthFlow` method.
 * **Design:** Delegation to the kit's async-local subject.
 */
export function identifyAuthFlowSubject(userId: string): void {
	AUTH_FLOWS.identifySubject(userId);
}

/**
 * Declarative decorator that wraps a method and durably records an
 * `AuthFlowEvent` (outbox `auth.flow`) on both success and failure, with
 * accurate timing. The host class MUST inject `authEvents: AuthFlowRecorder` (`AUTH_FLOW_RECORDER`)
 * — a host without it throws {@link AuthFlowTrackingError} instead of
 * silently recording nothing.
 *
 * The recorded `userId` is whatever the method passed to
 * {@link identifyAuthFlowSubject} (null when the flow never resolved a user,
 * e.g. forgot-password for an unknown email). The recorded `error` is the
 * failure's stable error code.
 *
 * **How to use:** `@TrackAuthFlow({ flow: "change-password" })` on an async service method that calls
 * `identifyAuthFlowSubject(userId)`.
 * **Where to use:** identity flows whose outcome must be audited.
 * **Design:** Decorator pattern — `@kit/identity`'s `FlowTracking`, bound to this product's recorder, error codes and
 * event schema.
 */
export function TrackAuthFlow(options: TrackAuthFlowOptions): TrackFlowDecorator {
	return AUTH_FLOWS.track(options);
}
