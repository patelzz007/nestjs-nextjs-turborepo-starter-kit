// ============================================
// react/own-profile-cache.ts — cache effects of a profile edit (web and mobile)
// ============================================
// Pure (no hooks), so every app's hook and every test share ONE definition of
// what a successful or failed `PATCH /auth/profile` does to the query cache.
// Keys come from the endpoint registry, never written by hand.

import type { QueryClient } from "@tanstack/react-query";
import { ApiErrorCodes, type Envelope, type OwnProfile } from "@workspace/shared";

import { ApiError } from "../errors";
import { apiRouter } from "../router";

/**
 * True when the API refused the edit because the profile changed since it was read (optimistic lock, 409 CONFLICT).
 *
 * **How to use:** `if (isStaleProfileVersionError(error)) showReloadedNotice()`.
 * **Where to use:** profile edit forms (web and mobile).
 * **Design:** a pure predicate (one definition of "stale").
 */
export function isStaleProfileVersionError(error: Error): boolean {
	return error instanceof ApiError && error.code === ApiErrorCodes.CONFLICT;
}

/**
 * After a successful edit: the response IS the new profile (with its new
 * `version`), so it replaces the cached one; `/auth/me` carries the name too
 * (topbar, menus) and is refetched.
 *
 * **How to use:** `onSuccess: (response) => applyOwnProfileUpdated(queryClient, response)`.
 * **Where to use:** every app's profile-edit hook.
 * **Design:** pure cache policy shared by every app (DRY); keys from the endpoint registry.
 */
export async function applyOwnProfileUpdated(queryClient: QueryClient, response: Envelope<OwnProfile>): Promise<void> {
	queryClient.setQueryData(apiRouter.auth.profile.queryKey(undefined), response, { updatedAt: response.meta.timestamp });
	await queryClient.invalidateQueries({ queryKey: apiRouter.auth.me.scopeKey(undefined) });
}

/**
 * After a stale-version refusal: reload the profile so the next edit is based on the current version (other
 * failures leave the cache alone).
 *
 * **How to use:** `onError: (error) => applyOwnProfileUpdateFailed(queryClient, error)`.
 * **Where to use:** every app's profile-edit hook.
 * **Design:** pure cache policy shared by every app (DRY).
 */
export async function applyOwnProfileUpdateFailed(queryClient: QueryClient, error: Error): Promise<void> {
	if (isStaleProfileVersionError(error)) {
		await queryClient.invalidateQueries({ queryKey: apiRouter.auth.profile.scopeKey(undefined) });
	}
}
