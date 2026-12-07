// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import type { SocialProvider } from "@workspace/shared";
import { describe, expect, it, vi } from "vitest";

import { SocialSignInButtons } from "../social-sign-in-buttons";

describe("SocialSignInButtons", () => {
	it("shows one button per provider and reports which was chosen", () => {
		const onSelect = vi.fn<(provider: SocialProvider) => void>();
		render(<SocialSignInButtons providers={["GOOGLE", "APPLE"]} pendingProvider={null} disabled={false} onSelect={onSelect} />);

		fireEvent.click(screen.getByRole("button", { name: "Continue with Apple" }));

		expect(onSelect).toHaveBeenCalledWith("APPLE");
		expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveProperty("disabled", false);
	});

	it("reads as opening the chosen provider and disables every button meanwhile", () => {
		render(<SocialSignInButtons providers={["GOOGLE", "FACEBOOK"]} pendingProvider="FACEBOOK" disabled={false} onSelect={vi.fn<(provider: SocialProvider) => void>()} />);

		expect(screen.getByRole("button", { name: "Opening Facebook..." })).toHaveProperty("disabled", true);
		expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveProperty("disabled", true);
	});

	it("disables every button while another step runs, and renders nothing with no provider", () => {
		const { container, rerender } = render(
			<SocialSignInButtons providers={["GOOGLE"]} pendingProvider={null} disabled onSelect={vi.fn<(provider: SocialProvider) => void>()} />,
		);
		expect(screen.getByRole("button", { name: "Continue with Google" })).toHaveProperty("disabled", true);

		rerender(<SocialSignInButtons providers={[]} pendingProvider={null} disabled={false} onSelect={vi.fn<(provider: SocialProvider) => void>()} />);
		expect(container.childElementCount).toBe(0);
	});
});
