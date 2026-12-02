import { act, renderHook } from "@testing-library/react-native";

import { COPY_FEEDBACK_MS, useCopyText } from "../showcase-copy";

/** Whether the next copy is refused by the clipboard. */
let mockRefuseCopy = false;
const mockCopied: string[] = [];

jest.mock("expo-clipboard", (): { readonly setStringAsync: (text: string) => Promise<boolean> } => ({
	setStringAsync: (text: string): Promise<boolean> => {
		if (mockRefuseCopy) {
			return Promise.reject(new Error("The clipboard is busy"));
		}
		mockCopied.push(text);
		return Promise.resolve(true);
	},
}));

beforeEach((): void => {
	jest.useFakeTimers();
	mockRefuseCopy = false;
	mockCopied.length = 0;
});

afterEach((): void => {
	jest.useRealTimers();
});

describe("useCopyText", () => {
	it("copies the text and shows it was copied for a moment", async () => {
		const { result } = await renderHook(() => useCopyText("const a = 1;"));
		await act(async (): Promise<void> => {
			result.current.copy();
			await Promise.resolve();
		});
		expect(mockCopied).toStrictEqual(["const a = 1;"]);
		expect(result.current.copied).toBe(true);

		await act((): void => {
			jest.advanceTimersByTime(COPY_FEEDBACK_MS);
		});
		expect(result.current.copied).toBe(false);
	});

	it("shows nothing copied when the clipboard refuses", async () => {
		mockRefuseCopy = true;
		const { result } = await renderHook(() => useCopyText("x"));
		await act(async (): Promise<void> => {
			result.current.copy();
			await Promise.resolve();
		});
		expect(mockCopied).toStrictEqual([]);
		expect(result.current.copied).toBe(false);
	});
});
