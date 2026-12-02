import { act, render } from "@testing-library/react-native";
import * as React from "react";

import { stubApi } from "../../../../../test/api-stub";
import { AppProviders, createTestRuntime } from "../../../../../test/app-harness";
import { ApiClientProvider, useApiClient } from "../../../../lib/api-context";
import { OFFLINE_ERROR_MESSAGE } from "../../../../lib/error-messages";
import { useRefreshSession } from "../use-refresh-session";

/** The refresh the probe saw last (reset before each test). */
let lastRefresh: (() => Promise<string | null>) | null = null;

function recordRefresh(refresh: () => Promise<string | null>): void {
	lastRefresh = refresh;
}

function Probe({ onRefresh }: { readonly onRefresh: (refresh: () => Promise<string | null>) => void }): null {
	onRefresh(useRefreshSession());
	return null;
}

/** The app's API client with no token transport: a client that cannot renew a session by itself. */
function WithoutTransport({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
	const client = useApiClient();
	const bare = React.useMemo(() => ({ ...client, context: { ...client.context, transport: undefined } }), [client]);
	return <ApiClientProvider client={bare}>{children}</ApiClientProvider>;
}

beforeEach((): void => {
	lastRefresh = null;
});

describe("useRefreshSession", () => {
	it("says the server is out of reach, and sends nothing, when the client has no token transport to renew with", async () => {
		const api = stubApi({});
		await render(
			<AppProviders runtime={createTestRuntime()}>
				<WithoutTransport>
					<Probe onRefresh={recordRefresh} />
				</WithoutTransport>
			</AppProviders>,
		);

		let answer: string | null = null;
		await act(async (): Promise<void> => {
			answer = (await lastRefresh?.()) ?? null;
		});

		expect(answer).toBe(OFFLINE_ERROR_MESSAGE);
		expect(api.calls).toHaveLength(0);
	});
});
