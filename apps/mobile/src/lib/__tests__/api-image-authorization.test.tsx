import { act, render, waitFor } from "@testing-library/react-native";
import * as React from "react";

import { ok, stubApi } from "../../../test/api-stub";
import { AppProviders, createTestRuntime, TEST_API_URL } from "../../../test/app-harness";
import { userJson } from "../../../test/fixtures";
import { testAccessToken } from "../../../test/jwt";
import { ApiImageAuthorizationProvider, useApiImageSources, type ApiImageSources } from "../api-image-authorization";

const PICTURE = "/github/pictures/uploads/shot?node=IC_1";

/** The sources the screen saw last (reset before each test). */
let lastSources: ApiImageSources | null = null;

function recordSources(sources: ApiImageSources): void {
	lastSources = sources;
}

/** Hands the sources the screen sees to the test, on every render. */
function Probe({ onSources }: { readonly onSources: (sources: ApiImageSources) => void }): null {
	onSources(useApiImageSources());
	return null;
}

function sourcesSeen(): ApiImageSources {
	if (lastSources === null) {
		throw new Error("The probe has not rendered");
	}
	return lastSources;
}

beforeEach((): void => {
	lastSources = null;
});

describe("pictures the API serves", () => {
	it("are asked for without a session once it is known nobody is signed in, and a failure then renews nothing", async () => {
		const api = stubApi({});
		await render(
			<AppProviders runtime={createTestRuntime()}>
				<ApiImageAuthorizationProvider>
					<Probe onSources={recordSources} />
				</ApiImageAuthorizationProvider>
			</AppProviders>,
		);

		await waitFor(() => {
			expect(sourcesSeen().sourceFor(PICTURE)).toEqual({ uri: `${TEST_API_URL}/api/v1${PICTURE}` });
		});
		await act((): void => {
			sourcesSeen().onFailed({ uri: `${TEST_API_URL}/api/v1${PICTURE}`, headers: { Authorization: "Bearer stale" } });
		});
		expect(api.calls).toHaveLength(0);
	});

	it("renew the session only once for failures that arrive together", async () => {
		const api = stubApi({ "GET /auth/me": ok(userJson()) });
		const runtime = createTestRuntime({}, { status: "signedIn", session: { scope: "full" } });
		await runtime.tokenProvider.saveTokens({ accessToken: testAccessToken(), refreshToken: "refresh-1" });
		await render(
			<AppProviders runtime={runtime}>
				<ApiImageAuthorizationProvider>
					<Probe onSources={recordSources} />
				</ApiImageAuthorizationProvider>
			</AppProviders>,
		);
		await waitFor(() => {
			expect(sourcesSeen().sourceFor(PICTURE)).not.toBeNull();
		});
		const failed = sourcesSeen().sourceFor(PICTURE) ?? { uri: PICTURE };

		// A picture asked for without the session (no Authorization) is not the session's to renew.
		await act((): void => {
			sourcesSeen().onFailed({ uri: PICTURE });
		});
		expect(api.callsTo("GET /auth/me")).toHaveLength(0);

		await act((): void => {
			sourcesSeen().onFailed(failed);
			sourcesSeen().onFailed(failed);
		});

		await waitFor(() => {
			expect(api.callsTo("GET /auth/me")).toHaveLength(1);
		});
	});

	it("keep nothing from a token read that finishes after the screen has gone", async () => {
		stubApi({});
		const runtime = createTestRuntime();
		let deliver: (token: string | null) => void = (): void => undefined;
		jest.spyOn(runtime.tokenProvider, "getAccessToken").mockReturnValue(
			new Promise((resolve: (token: string | null) => void): void => {
				deliver = resolve;
			}),
		);
		const view = await render(
			<AppProviders runtime={runtime}>
				<ApiImageAuthorizationProvider>
					<Probe onSources={recordSources} />
				</ApiImageAuthorizationProvider>
			</AppProviders>,
		);
		const before = sourcesSeen();

		await view.unmount();
		await act(async (): Promise<void> => {
			deliver("late-token");
			await Promise.resolve();
		});

		expect(sourcesSeen()).toBe(before);
		expect(before.sourceFor(PICTURE)).toBeNull();
	});

	it("refuse a screen outside their provider", async () => {
		jest.spyOn(console, "error").mockImplementation((): void => undefined);

		await expect(
			render(
				<AppProviders runtime={createTestRuntime()}>
					<Probe onSources={recordSources} />
				</AppProviders>,
			),
		).rejects.toThrow("useApiImageSources must be used inside <ApiImageAuthorizationProvider>.");
	});
});
