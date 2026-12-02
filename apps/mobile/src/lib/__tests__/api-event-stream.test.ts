import { waitFor } from "@testing-library/react-native";

import { fail, ok, stubApi } from "../../../test/api-stub";
import { createTestRuntime } from "../../../test/app-harness";
import * as expoFetch from "../../../test/expo-fetch-fake";
import { userJson } from "../../../test/fixtures";
import { testAccessToken } from "../../../test/jwt";
import { openApiEventStream } from "../api-event-stream";
import type { ServerEventStreamState } from "../server-events";

const PATH = "/notifications/stream?surface=CUSTOMER";

async function signedInRuntime(): Promise<ReturnType<typeof createTestRuntime>> {
	const runtime = createTestRuntime({}, { status: "signedIn", session: { scope: "full" } });
	await runtime.tokenProvider.saveTokens({ accessToken: testAccessToken(), refreshToken: "refresh-1" });
	return runtime;
}

describe("openApiEventStream", () => {
	it("renews an expired session with a signed-in read, then goes on to reconnect", async () => {
		const api = stubApi({ "GET /auth/me": ok(userJson()) });
		const runtime = await signedInRuntime();
		const states: ServerEventStreamState[] = [];
		expoFetch.refuseNext(401);

		const stream = openApiEventStream({
			runtime,
			api: runtime.apiClient.api,
			path: PATH,
			onEvent: (): void => undefined,
			onState: (state: ServerEventStreamState): void => {
				states.push(state);
			},
		});

		await waitFor(() => {
			expect(states).toContain("reconnecting");
		});
		expect(api.callsTo("GET /auth/me")).toHaveLength(1);
		stream.close();
	});

	it("stops when the session cannot be renewed", async () => {
		stubApi({ "GET /auth/me": fail(401, "REFRESH_TOKEN_INVALID", "Refresh token is invalid") });
		const runtime = await signedInRuntime();
		const states: ServerEventStreamState[] = [];
		expoFetch.refuseNext(401);

		openApiEventStream({
			runtime,
			api: runtime.apiClient.api,
			path: PATH,
			onEvent: (): void => undefined,
			onState: (state: ServerEventStreamState): void => {
				states.push(state);
			},
		});

		await waitFor(() => {
			expect(states.at(-1)).toBe("closed");
		});
		expect(expoFetch.openStreams()).toEqual([]);
	});
});
