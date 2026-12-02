// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MerchantKybBusinessFields, type MerchantKybFieldValues } from "../fields";

const VALUES: MerchantKybFieldValues = {
	businessName: "Acme Coffee",
	legalName: "Acme Coffee Sdn Bhd",
	addressText: "1 Jalan Ampang",
	contactPhone: "+60312345678",
	registrationNo: "",
	taxId: "",
	documentType: "",
	documents: [],
};

afterEach((): void => {
	cleanup();
});

describe("MerchantKybBusinessFields", () => {
	it("edits the business name", () => {
		const onChange = vi.fn<(field: string, value: string) => void>();
		render(<MerchantKybBusinessFields values={VALUES} onChange={onChange} idPrefix="test" />, { wrapper: UiKitTestProviders });

		fireEvent.change(screen.getByLabelText("Business name"), { target: { value: "Acme Roasters" } });

		expect(onChange).toHaveBeenCalledWith("businessName", "Acme Roasters");
	});

	it("locks a business name the invite set, saying where to change it, and hides the fields it is told to", () => {
		render(<MerchantKybBusinessFields values={VALUES} idPrefix="test" businessNameReadOnly showLegalName={false} showAddress={false} />, { wrapper: UiKitTestProviders });

		expect(screen.getByLabelText<HTMLInputElement>("Business name").disabled).toBe(true);
		expect(screen.getByText(/Set on your invite by the platform admin\./u)).toBeTruthy();
		expect(screen.queryByLabelText("Registered legal name")).toBeNull();
		expect(screen.queryByLabelText("Business address")).toBeNull();
	});
});
