// @vitest-environment jsdom
// The composer's picture upload through the real API client over a routed fetch: a store's picture goes up as the
// store's file, a platform picture as the staff member's own; a picture without a public copy is refused.
import { renderHook } from "@testing-library/react";
import { epochMs, type FileDetailResponse, type UserResponse } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ApiRouter } from "../../../api/endpoints";
import type { ApiClient } from "../../../api/use-api";
import { userFixture } from "../../../../testing/auth-fixtures";
import { envelopeResponse, routedFetch, testApiClient } from "../../../../testing/routed-fetch";
import { BroadcastPictureNotPublishedError, useBroadcastPictureUpload, type BroadcastPictureTarget } from "../use-broadcast-picture-upload";

interface AuthState {
	api: ApiClient<ApiRouter> | null;
	user: UserResponse | null;
}

const auth = vi.hoisted((): AuthState => ({ api: null, user: null }));

vi.mock("../../../contexts/identity", () => ({
	useAuth: (): AuthState => auth,
}));

const FILE_ID = "4d9a3f5e-2f6b-4c55-8f0c-9a4b1c2d3e4f";
const PUBLIC_URL = "https://cdn.example.test/broadcast.webp";

function fileDetail(publicUrl: string | null): FileDetailResponse {
	return {
		file: {
			id: FILE_ID,
			category: "BROADCAST_IMAGE",
			visibility: "PUBLIC",
			originalName: "offer.png",
			mimeType: "image/png",
			sizeBytes: 4,
			status: "READY",
			scanStatus: null,
			publicUrl,
			uploadedAt: epochMs(0),
		},
	};
}

function network(publicUrl: string | null): ReturnType<typeof routedFetch> {
	return routedFetch([
		{
			method: "POST",
			path: /\/files\/upload-url$/u,
			answer: (): Response => envelopeResponse({ fileId: FILE_ID, objectPath: "tmp/offer.png", expiresIn: 300, method: "PUT", uploadUrl: "http://storage.test/upload" }),
		},
		{ method: "PUT", path: /^\/upload$/u, answer: (): Response => new Response(null, { status: 200 }) },
		{ method: "POST", path: /\/complete$/u, answer: (): Response => envelopeResponse(fileDetail(publicUrl)) },
		{ method: "GET", path: /\/files\/[^/]+$/u, answer: (): Response => envelopeResponse(fileDetail(publicUrl)) },
	]);
}

function png(): File {
	return new File(["\u0089PNG"], "offer.png", { type: "image/png" });
}

function pictureUpload(target: BroadcastPictureTarget): ReturnType<typeof useBroadcastPictureUpload> {
	return renderHook(() => useBroadcastPictureUpload(target)).result.current;
}

beforeEach((): void => {
	auth.api = testApiClient();
	auth.user = userFixture({ id: "0193f2c4-0000-7000-8000-0000000000e9" });
});

afterEach((): void => {
	vi.unstubAllGlobals();
});

describe("useBroadcastPictureUpload", () => {
	it("uploads a store's picture as the store's file and answers its public address", async () => {
		const calls = network(PUBLIC_URL);
		vi.stubGlobal("fetch", calls.fetch);

		const upload = pictureUpload({ kind: "tenant", tenantSlug: "acme-coffee" });

		await expect(upload?.upload(png())).resolves.toStrictEqual({ fileId: FILE_ID, src: PUBLIC_URL });
		expect(upload?.accept).toContain("image/png");
		expect(calls.calls.at(0)?.url.pathname).toMatch(/\/tenants\/acme-coffee\/files\/upload-url$/u);
	});

	it("uploads a platform picture as the signed-in staff member's own", async () => {
		const calls = network(PUBLIC_URL);
		vi.stubGlobal("fetch", calls.fetch);

		await expect(pictureUpload({ kind: "platform" })?.upload(png())).resolves.toMatchObject({ src: PUBLIC_URL });
		expect(calls.calls.at(0)?.url.pathname).toMatch(/[^s]\/files\/upload-url$/u);
	});

	it("offers no platform upload before the session is known", () => {
		auth.user = null;

		expect(pictureUpload({ kind: "platform" })).toBeUndefined();
	});

	it("refuses a picture that has no public copy, and a file that is not an allowed image", async () => {
		vi.stubGlobal("fetch", network(null).fetch);
		const upload = pictureUpload({ kind: "tenant", tenantSlug: "acme-coffee" });

		await expect(upload?.upload(png())).rejects.toBeInstanceOf(BroadcastPictureNotPublishedError);
		await expect(upload?.upload(new File(["%PDF"], "offer.pdf", { type: "application/pdf" }))).rejects.toThrow("Choose a JPEG, PNG, WebP or AVIF image.");
	});
});
