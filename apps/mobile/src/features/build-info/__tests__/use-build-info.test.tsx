import { act, renderHook, waitFor } from "@testing-library/react-native";
import * as React from "react";

import { AppProviders, createTestRuntime, TEST_BUILD_IDENTITY } from "../../../../test/app-harness";
import type { BuildIdentity } from "../../../lib/build-identity";
import { useBuildInfo } from "../use-build-info";

const UPDATED_AT = new Date(Date.UTC(2026, 10, 20, 9, 30));

function renderBuildInfo(build: BuildIdentity): ReturnType<typeof renderHook<ReturnType<typeof useBuildInfo>, object>> {
	const runtime = createTestRuntime({ build });
	return renderHook(() => useBuildInfo(), {
		wrapper: ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => <AppProviders runtime={runtime}>{children}</AppProviders>,
	});
}

describe("useBuildInfo", () => {
	it("says when the running update was published", async () => {
		const { result } = await renderBuildInfo({ ...TEST_BUILD_IDENTITY, runningUpdateCreatedAt: UPDATED_AT, isEmbeddedLaunch: false });

		expect(result.current.moment?.word).toBe("Updated");
		expect(result.current.moment?.line).toMatch(/^Updated /u);
	});

	it("shows the type and version only when the install time cannot be read", async () => {
		const readInstalledAt = jest.fn((): Promise<Date | null> => Promise.reject(new Error("not available")));
		const { result } = await renderBuildInfo({ ...TEST_BUILD_IDENTITY, readInstalledAt });

		await waitFor(() => {
			expect(readInstalledAt).toHaveBeenCalledTimes(1);
		});
		expect(result.current.moment).toBeNull();
	});

	it("keeps no install time that arrives after the screen has gone", async () => {
		let deliver: (at: Date | null) => void = (): void => undefined;
		const readInstalledAt = (): Promise<Date | null> =>
			new Promise((resolve: (at: Date | null) => void): void => {
				deliver = resolve;
			});
		const { result, unmount } = await renderBuildInfo({ ...TEST_BUILD_IDENTITY, kind: "production", readInstalledAt });

		await unmount();
		await act(async (): Promise<void> => {
			deliver(UPDATED_AT);
			await Promise.resolve();
		});
		expect(result.current.moment).toBeNull();
	});
});
