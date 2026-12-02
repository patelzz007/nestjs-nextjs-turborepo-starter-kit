import type { PosPairedTerminal } from "@workspace/shared";
import { act, renderHook, waitFor } from "@testing-library/react-native";

import { memorySecureStore } from "../../../../test/secure-store-memory";
import { pairedTerminalOf, savePairedTerminal } from "../paired-terminal";
import { usePairedTerminal } from "../use-paired-terminal";

const PAIRED: PosPairedTerminal = {
	apiKey: "mk_live_abc123",
	terminalId: "TERM-7F3K9QX2",
	terminalName: "Front counter",
	tenant: { id: "2c7e9a14-5b3d-4f8e-a1c6-9d0b3e7f2a58", slug: "kopi-co", displayName: "Kopi & Co" },
	location: { id: "5b1f2c4e-8a3d-4e6f-9b7a-1c2d3e4f5a6b", name: "KLCC" },
};

const TERMINAL = pairedTerminalOf(PAIRED);

describe("usePairedTerminal", () => {
	it("is unreadable when the store fails, and reads it again on reload", async () => {
		memorySecureStore.getItemAsync.mockRejectedValue(new Error("Keystore locked"));
		const { result } = await renderHook(usePairedTerminal);
		await waitFor((): void => {
			expect(result.current.state.status).toBe("unreadable");
		});

		memorySecureStore.reset();
		await savePairedTerminal(TERMINAL);
		await act((): void => {
			result.current.reload();
		});
		await waitFor((): void => {
			expect(result.current.state).toStrictEqual({ status: "paired", terminal: TERMINAL });
		});
	});

	it("pairs and unpairs, keeping what it saved", async () => {
		const { result } = await renderHook(usePairedTerminal);
		await waitFor((): void => {
			expect(result.current.state.status).toBe("unpaired");
		});
		await act(async (): Promise<void> => {
			await result.current.pair(TERMINAL);
		});
		expect(result.current.state).toStrictEqual({ status: "paired", terminal: TERMINAL });
		await act(async (): Promise<void> => {
			await result.current.unpair();
		});
		expect(result.current.state.status).toBe("unpaired");
	});

	it("drops a read that settles after it is gone, whether it worked or failed", async () => {
		const reads: { resolve: (value: string | null) => void; reject: (error: Error) => void }[] = [];
		memorySecureStore.getItemAsync.mockImplementation(
			(): Promise<string | null> =>
				new Promise((resolve: (value: string | null) => void, reject: (error: Error) => void): void => {
					reads.push({ resolve, reject });
				}),
		);
		const worked = await renderHook(usePairedTerminal);
		const readsPerTerminal = reads.length;
		const failed = await renderHook(usePairedTerminal);
		await worked.unmount();
		await failed.unmount();
		await act(async (): Promise<void> => {
			reads.slice(0, readsPerTerminal).forEach((read): void => {
				read.resolve(null);
			});
			reads.slice(readsPerTerminal).forEach((read): void => {
				read.reject(new Error("Keystore locked"));
			});
			await Promise.resolve();
		});
		expect(worked.result.current.state.status).toBe("loading");
		expect(failed.result.current.state.status).toBe("loading");
	});
});
