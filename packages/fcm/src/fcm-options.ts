import { VendorCallOptionsSchema, type VendorEndpoint } from "@kit/effect";
import { z } from "zod";

// Firebase Cloud Messaging HTTP v1 (https://firebase.google.com/docs/reference/fcm/rest/v1/projects.messages, read
// 2026-12-04). A service account signs a JWT that Google's OAuth endpoint exchanges for an hour-long access token;
// sends carry it as a Bearer token. Two hosts, so the kit's endpoint has no base URL and operations name full URLs.

/** The FCM v1 API root. */
export const FCM_BASE_URL = "https://fcm.googleapis.com/v1";
/** Google's OAuth 2.0 token endpoint (also the JWT's audience). */
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
/** The OAuth scope that allows sending FCM messages. */
export const FCM_SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

/** The fields of a service account key file the kit reads. */
export const GoogleServiceAccountSchema = z.object({ project_id: z.string().min(1), client_email: z.string().min(1), private_key: z.string().min(1) });
export type GoogleServiceAccount = z.output<typeof GoogleServiceAccountSchema>;

/** What the kit needs: the service account key file's JSON and the call policy (defaults from `@kit/effect`). */
export const FcmOptionsSchema = VendorCallOptionsSchema.extend({ serviceAccountJson: z.string().min(1) });
export type FcmOptions = z.output<typeof FcmOptionsSchema>;
export type FcmOptionsInput = z.input<typeof FcmOptionsSchema>;

const JsonSchema = z.json();

/**
 * The service account in a key file's JSON; throws a `ZodError` for text that is not one (refused at start-up).
 *
 * **How to use:** `serviceAccountOf(options.serviceAccountJson)`.
 * **Where to use:** {@link FcmClient}'s constructor.
 * **Design:** SRP — one parse, validated by its schema.
 */
export function serviceAccountOf(json: string): GoogleServiceAccount {
	return GoogleServiceAccountSchema.parse(jsonOrNull(json));
}

/**
 * Text read as JSON, or null when it is not JSON.
 *
 * **Design:** SRP — one tolerant parse; the schema above judges the shape.
 */
function jsonOrNull(text: string): z.output<typeof JsonSchema> | null {
	try {
		return JsonSchema.parse(JSON.parse(text));
	} catch {
		return null;
	}
}

/**
 * The fixed headers of every call, and no base URL (the token and send operations are on different hosts).
 *
 * **How to use:** `forVendor(transport, fcmEndpoint())`.
 * **Where to use:** building the kit's HTTP layer ({@link FcmClient} does it).
 * **Design:** SRP — the shared request shaping; the access token is added per send (it changes hourly).
 */
export function fcmEndpoint(): VendorEndpoint {
	return { baseUrl: "", headers: { accept: "application/json" } };
}
