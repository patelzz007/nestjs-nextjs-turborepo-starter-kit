import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import * as React from "react";

import { prettyJson, type ApiExchange } from "../api-exchange";
import { TillApiExchange } from "../till-api-exchange";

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

const EXCHANGE: ApiExchange = {
	method: "POST",
	path: "/pos/redemptions/validate",
	requestHeaders: { "x-api-key": "rk_live_••••cdef" },
	requestBody: { codes: [{ token: "k3J9" }] },
	responseBody: { success: true },
	succeeded: true,
};

/** Lets the clipboard's answer, and the render after it, land. */
async function settleClipboard(): Promise<void> {
	await act(async (): Promise<void> => {
		await Promise.resolve();
	});
}

beforeEach((): void => {
	mockRefuseCopy = false;
	mockCopied.length = 0;
});

describe("TillApiExchange", () => {
	it("copies each block on its own, and shows which one was copied", async () => {
		await render(<TillApiExchange exchange={EXCHANGE} />);
		const body = screen.getByTestId("till-exchange-request-body");
		await fireEvent.press(within(body).getByRole("button", { name: "Copy code" }));
		await settleClipboard();
		expect(mockCopied).toStrictEqual([prettyJson(EXCHANGE.requestBody)]);
		expect(within(body).getByRole("button", { name: "Copied" })).toBeOnTheScreen();
		expect(within(screen.getByTestId("till-exchange-response-body")).getByRole("button", { name: "Copy code" })).toBeOnTheScreen();
	});

	it("shows nothing copied when the clipboard refuses", async () => {
		mockRefuseCopy = true;
		await render(<TillApiExchange exchange={EXCHANGE} title="Redeem" testID="checkout" />);
		const headers = screen.getByTestId("checkout-request-headers");
		await fireEvent.press(within(headers).getByRole("button", { name: "Copy code" }));
		await settleClipboard();
		expect(mockCopied).toStrictEqual([]);
		expect(within(headers).getByRole("button", { name: "Copy code" })).toBeOnTheScreen();
	});
});
