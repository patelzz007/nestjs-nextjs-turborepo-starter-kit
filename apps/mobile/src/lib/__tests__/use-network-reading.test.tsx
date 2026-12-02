import { act, renderHook } from "@testing-library/react-native";
import * as Network from "expo-network";

import { listenerCount, OFFLINE_STATE, ONLINE_STATE, setState } from "../../../test/network-fake";
import { useNetworkReading } from "../use-network-reading";

describe("useNetworkReading", () => {
	it("reads the network state, follows its changes, and stops listening on unmount", async () => {
		const { result, unmount } = await renderHook(() => useNetworkReading());
		expect(result.current).toEqual(ONLINE_STATE);

		await act((): void => {
			setState(OFFLINE_STATE);
		});
		expect(result.current).toEqual(OFFLINE_STATE);

		await unmount();
		expect(listenerCount()).toBe(0);
	});

	it("stays unknown when the first read fails, until the first change event", async () => {
		jest.spyOn(Network, "getNetworkStateAsync").mockRejectedValue(new Error("not available"));
		const { result } = await renderHook(() => useNetworkReading());
		await act(async (): Promise<void> => {
			await Promise.resolve();
		});
		expect(result.current).toEqual({});

		await act((): void => {
			setState(OFFLINE_STATE);
		});
		expect(result.current).toEqual(OFFLINE_STATE);
	});

	it("keeps nothing from a first read that finishes after the screen has gone", async () => {
		let deliver: (state: Network.NetworkState) => void = (): void => undefined;
		jest.spyOn(Network, "getNetworkStateAsync").mockReturnValue(
			new Promise((resolve: (state: Network.NetworkState) => void): void => {
				deliver = resolve;
			}),
		);
		const { result, unmount } = await renderHook(() => useNetworkReading());

		await unmount();
		await act(async (): Promise<void> => {
			deliver(ONLINE_STATE);
			await Promise.resolve();
		});
		expect(result.current).toEqual({});
	});
});
