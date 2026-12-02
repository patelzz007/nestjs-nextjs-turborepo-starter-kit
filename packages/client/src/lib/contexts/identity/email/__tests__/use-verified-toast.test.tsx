// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { toastMessage } from "@workspace/ui/components/toast";
import { StrictMode, type JSX, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useEmailVerifiedToast } from "../use-verified-toast";
import { markEmailVerifiedToast } from "../verified-toast";

afterEach(() => {
	vi.restoreAllMocks();
	window.sessionStorage.clear();
});

function Strict({ children }: { readonly children: ReactNode }): JSX.Element {
	return <StrictMode>{children}</StrictMode>;
}

describe("useEmailVerifiedToast", () => {
	it("shows the toast the verify page left behind exactly once, even when the effect runs twice", () => {
		const success = vi.spyOn(toastMessage, "success").mockReturnValue("toast");
		markEmailVerifiedToast();

		renderHook(useEmailVerifiedToast, { wrapper: Strict });

		expect(success).toHaveBeenCalledTimes(1);
		expect(success).toHaveBeenCalledWith(expect.objectContaining({ title: "Email verified" }));
	});

	it("shows nothing when no verification happened", () => {
		const success = vi.spyOn(toastMessage, "success").mockReturnValue("toast");

		renderHook(useEmailVerifiedToast);

		expect(success).not.toHaveBeenCalled();
	});
});
