// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClientTestProviders } from "@workspace/client/testing/client-test-providers";
import type { MerchantCreateTerminalInput } from "@workspace/shared";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddTerminalDialog, type AddTerminalDialogProps, type TerminalStoreOption } from "@/contexts/pos/components/terminals/add-terminal-dialog";
import { chooseOption } from "@/testing/select";

const KLCC: TerminalStoreOption = { id: "0199a1b2-0000-7000-8000-0000000000b1", name: "KLCC" };
const BANGSAR: TerminalStoreOption = { id: "0199a1b2-0000-7000-8000-0000000000b2", name: "Bangsar" };

const onSubmit = vi.fn<(input: MerchantCreateTerminalInput) => void>();

function renderDialog(props: Partial<AddTerminalDialogProps>): void {
	render(
		<ClientTestProviders>
			<AddTerminalDialog
				open
				onOpenChange={vi.fn()}
				stores={[KLCC, BANGSAR]}
				defaultStoreId={undefined}
				isPending={false}
				submissionError={null}
				onSubmit={onSubmit}
				{...props}
			/>
		</ClientTestProviders>,
	);
}

function form(): HTMLFormElement {
	const found = screen.getByRole("button", { name: "Add terminal" }).closest("form");
	if (found === null) {
		throw new Error("the dialog has no form");
	}
	return found;
}

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("AddTerminalDialog", () => {
	it("adds a named till at the store the merchant picks", async () => {
		renderDialog({});

		fireEvent.change(screen.getByLabelText("Terminal name"), { target: { value: "  Front counter " } });
		await chooseOption("Store", "Bangsar");
		fireEvent.change(screen.getByLabelText("Terminal ID (optional)"), { target: { value: "KL-REGISTER-01" } });
		fireEvent.submit(form());

		expect(onSubmit).toHaveBeenCalledWith({ name: "Front counter", locationId: BANGSAR.id, terminalId: "KL-REGISTER-01" });
	});

	it("sends nothing while the draft is incomplete", () => {
		renderDialog({ defaultStoreId: KLCC.id });

		fireEvent.submit(form());

		expect(screen.getByRole("button", { name: "Add terminal" }).hasAttribute("disabled")).toBe(true);
		expect(onSubmit).not.toHaveBeenCalled();
	});

	it("explains that a store must exist first when there is none", () => {
		renderDialog({ stores: [] });

		expect(screen.getByText(/No active store yet/u)).toBeTruthy();
	});

	it("shows the API's answer on the store, on the terminal id, or for the whole form", () => {
		renderDialog({ submissionError: { kind: "field", field: "store", message: "That store is closed." } });
		expect(screen.getByRole("alert").textContent).toBe("That store is closed.");
		expect(screen.getByLabelText("Store").getAttribute("aria-describedby")).toBe("terminal-store-error");
		cleanup();

		renderDialog({ submissionError: { kind: "field", field: "terminalId", message: "That ID is taken." } });
		expect(screen.getByRole("alert").textContent).toBe("That ID is taken.");
		expect(screen.getByLabelText("Terminal ID (optional)").getAttribute("aria-describedby")).toBe("terminal-id-hint terminal-id-error");
		cleanup();

		renderDialog({ submissionError: { kind: "form", message: "Something went wrong." } });
		expect(screen.getByRole("alert").textContent).toBe("Something went wrong.");
	});
});
