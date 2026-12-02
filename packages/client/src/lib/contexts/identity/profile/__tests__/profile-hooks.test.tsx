// @vitest-environment jsdom
// The own-profile hooks through the real API client over a routed fetch: reading the profile (seeded from the
// server's copy), editing it, and uploading or removing the avatar — each success reloads, each failure is reported.
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { epochMs, type FileDetailResponse, type OwnProfile } from "@workspace/shared";
import type { JSX, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiRouter } from "../../../../api/endpoints";
import type { ApiClient } from "../../../../api/use-api";
import { envelopeFixture } from "../../../../../testing/auth-fixtures";
import { envelopeResponse, routedFetch, testApiClient, type FetchRoute } from "../../../../../testing/routed-fetch";
import { useOwnProfile, useUpdateOwnProfile } from "../use-own-profile";
import { useRemoveProfileAvatar, useUploadProfileAvatar } from "../use-profile-avatar";

const auth = vi.hoisted((): { api: ApiClient<ApiRouter> | null } => ({ api: null }));

vi.mock("../../index", () => ({ useAuth: (): { readonly api: ApiClient<ApiRouter> | null } => auth }));

const USER_ID = "0193f2c4-0000-7000-8000-0000000000a7";
const FILE_ID = "4d9a3f5e-2f6b-4c55-8f0c-9a4b1c2d3e4f";

const PROFILE: OwnProfile = {
	id: USER_ID,
	email: "ada@example.test",
	fullName: "Ada Lovelace",
	avatar: null,
	language: "en",
	version: 3,
	createdAt: epochMs(0),
	updatedAt: epochMs(0),
};

const AVATAR_FILE: FileDetailResponse = {
	file: {
		id: FILE_ID,
		category: "USER_AVATAR",
		visibility: "PUBLIC",
		originalName: "me.png",
		mimeType: "image/png",
		sizeBytes: 4,
		status: "READY",
		scanStatus: null,
		publicUrl: "https://cdn.example.test/me.png",
		uploadedAt: epochMs(0),
	},
};

const PROFILE_ROUTES: readonly FetchRoute[] = [
	{ method: "GET", path: /\/auth\/profile$/u, answer: (): Response => envelopeResponse(PROFILE) },
	{ method: "GET", path: /\/auth\/me$/u, answer: (): Response => new Response(null, { status: 204 }) },
];

let queryClient: QueryClient;

function wrapper({ children }: { readonly children: ReactNode }): JSX.Element {
	return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

beforeEach((): void => {
	queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
	auth.api = testApiClient();
});

afterEach((): void => {
	vi.unstubAllGlobals();
});

describe("useOwnProfile", () => {
	it("starts from the server's copy", () => {
		vi.stubGlobal("fetch", routedFetch(PROFILE_ROUTES).fetch);

		const { result } = renderHook(() => useOwnProfile(envelopeFixture({ ...PROFILE, fullName: "From the server" })), { wrapper });

		expect(result.current.data?.data.fullName).toBe("From the server");
	});
});

describe("useUpdateOwnProfile", () => {
	it("hands back the saved profile", async () => {
		vi.stubGlobal(
			"fetch",
			routedFetch([
				...PROFILE_ROUTES,
				{ method: "PATCH", path: /\/auth\/profile$/u, answer: (): Response => envelopeResponse({ ...PROFILE, fullName: "Ada King", version: 4 }) },
			]).fetch,
		);
		const onSuccess = vi.fn<(profile: OwnProfile) => void>();
		const { result } = renderHook(() => useUpdateOwnProfile({ onSuccess, onError: vi.fn() }), { wrapper });

		act((): void => {
			result.current.mutate({ fullName: "Ada King", version: 3 });
		});

		await waitFor((): void => {
			expect(onSuccess).toHaveBeenCalledWith(expect.objectContaining({ fullName: "Ada King", version: 4 }));
		});
	});

	it("reports a refused edit", async () => {
		vi.stubGlobal(
			"fetch",
			routedFetch([...PROFILE_ROUTES, { method: "PATCH", path: /\/auth\/profile$/u, answer: (): Response => envelopeResponse({ message: "nope" }, 500) }]).fetch,
		);
		const onError = vi.fn<(error: Error) => void>();
		const { result } = renderHook(() => useUpdateOwnProfile({ onError }), { wrapper });

		act((): void => {
			result.current.mutate({ fullName: "Ada King", version: 3 });
		});

		await waitFor((): void => {
			expect(onError).toHaveBeenCalledTimes(1);
		});
	});
});

describe("useUploadProfileAvatar / useRemoveProfileAvatar", () => {
	const uploadRoutes: readonly FetchRoute[] = [
		...PROFILE_ROUTES,
		{
			method: "POST",
			path: /\/files\/upload-url$/u,
			answer: (): Response => envelopeResponse({ fileId: FILE_ID, objectPath: "tmp/me.png", expiresIn: 300, method: "PUT", uploadUrl: "http://storage.test/upload" }),
		},
		{ method: "PUT", path: /^\/upload$/u, answer: (): Response => new Response(null, { status: 200 }) },
		{ method: "POST", path: /\/complete$/u, answer: (): Response => envelopeResponse(AVATAR_FILE) },
		{ method: "GET", path: /\/files\/[^/]+$/u, answer: (): Response => envelopeResponse(AVATAR_FILE) },
		{ method: "DELETE", path: /\/files\/[^/]+$/u, answer: (): Response => envelopeResponse({ success: true }) },
	];

	it("uploads an avatar, then reloads the profile", async () => {
		vi.stubGlobal("fetch", routedFetch(uploadRoutes).fetch);
		const onSuccess = vi.fn<() => void>();
		const { result } = renderHook(() => useUploadProfileAvatar({ onSuccess, onError: vi.fn() }), { wrapper });

		act((): void => {
			result.current.mutate({ userId: USER_ID, file: new File(["\u0089PNG"], "me.png", { type: "image/png" }) });
		});

		await waitFor((): void => {
			expect(onSuccess).toHaveBeenCalledTimes(1);
		});
	});

	it("refuses a file that is not an image, without uploading", async () => {
		const network = routedFetch(uploadRoutes);
		vi.stubGlobal("fetch", network.fetch);
		const onError = vi.fn<(error: Error) => void>();
		const { result } = renderHook(() => useUploadProfileAvatar({ onError }), { wrapper });

		act((): void => {
			result.current.mutate({ userId: USER_ID, file: new File(["%PDF"], "me.pdf", { type: "application/pdf" }) });
		});

		await waitFor((): void => {
			expect(onError).toHaveBeenCalledTimes(1);
		});
		expect(network.calls).toEqual([]);
	});

	it("removes the avatar, and reports a failed removal", async () => {
		vi.stubGlobal("fetch", routedFetch(uploadRoutes).fetch);
		const onSuccess = vi.fn<() => void>();
		const removed = renderHook(() => useRemoveProfileAvatar({ onSuccess, onError: vi.fn() }), { wrapper });

		act((): void => {
			removed.result.current.mutate({ fileId: FILE_ID });
		});
		await waitFor((): void => {
			expect(onSuccess).toHaveBeenCalledTimes(1);
		});

		vi.stubGlobal("fetch", routedFetch(PROFILE_ROUTES).fetch);
		const onError = vi.fn<(error: Error) => void>();
		const failing = renderHook(() => useRemoveProfileAvatar({ onError }), { wrapper });
		act((): void => {
			failing.result.current.mutate({ fileId: FILE_ID });
		});
		await waitFor((): void => {
			expect(onError).toHaveBeenCalledTimes(1);
		});
	});
});
