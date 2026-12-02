import { act, renderHook, waitFor } from "@testing-library/react-native";

import { MOBILE_DEMO_ACCOUNTS } from "../../../../lib/demo-account-list";
import * as Env from "../../../../lib/env";
import { loadDemoAccounts, useDemoAccounts, type DemoAccount } from "../demo-accounts";

describe("loadDemoAccounts", () => {
	it("offers the seeded logins in a development build (__DEV__ under Jest)", async () => {
		await expect(loadDemoAccounts()).resolves.toBe(MOBILE_DEMO_ACCOUNTS);
	});

	it("covers every role asked for: super admin, admin, manager, both owners, a cashier and two customers", () => {
		expect(MOBILE_DEMO_ACCOUNTS.map((account: DemoAccount): string => account.label)).toStrictEqual([
			"Super Admin",
			"Admin",
			"Manager",
			"KL Owner",
			"Melaka Owner",
			"KL Cashier",
			"Customer",
			"Bishen Patel",
		]);
		expect(new Set(MOBILE_DEMO_ACCOUNTS.map((account: DemoAccount): string => account.email)).size).toBe(MOBILE_DEMO_ACCOUNTS.length);
	});
});

describe("useDemoAccounts", () => {
	it("starts empty, then holds the loaded logins", async () => {
		const { result } = await renderHook(() => useDemoAccounts());

		await waitFor(() => {
			expect(result.current).toBe(MOBILE_DEMO_ACCOUNTS);
		});
	});

	it("offers none when the list cannot be loaded", async () => {
		const load = jest.spyOn(Env, "loadBundledDemoAccounts").mockRejectedValue(new Error("bundle missing"));
		const { result } = await renderHook(() => useDemoAccounts());

		await waitFor(() => {
			expect(load).toHaveBeenCalledTimes(1);
		});
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});
		expect(result.current).toStrictEqual([]);
	});

	it("keeps nothing that arrives after the screen has gone", async () => {
		let deliver: (accounts: readonly DemoAccount[]) => void = (): void => undefined;
		jest.spyOn(Env, "loadBundledDemoAccounts").mockReturnValue(
			new Promise((resolve: (accounts: readonly DemoAccount[]) => void): void => {
				deliver = resolve;
			}),
		);
		const { result, unmount } = await renderHook(() => useDemoAccounts());

		await unmount();
		await act(async (): Promise<void> => {
			deliver(MOBILE_DEMO_ACCOUNTS);
			await Promise.resolve();
		});
		expect(result.current).toStrictEqual([]);
	});
});
