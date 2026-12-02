// @vitest-environment jsdom
// The releases pages' environment note: which environment this is (production stands out), and whether rule changes
// wait for a second person; nothing while it loads.
import { cleanup, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EnvironmentNote } from "../environment-note";

interface EnvironmentAnswer {
	readonly environment: string;
	readonly approvalsRequired: boolean;
}

const answer = vi.hoisted((): { current: EnvironmentAnswer | undefined } => ({ current: undefined }));

vi.mock("@workspace/client/lib/contexts/identity", () => ({
	useAuth: (): object => ({
		api: { featureFlags: { environment: { useQuery: (): object => ({ data: answer.current === undefined ? undefined : { data: answer.current } }) } } },
	}),
}));

afterEach((): void => {
	cleanup();
	answer.current = undefined;
});

describe("EnvironmentNote", () => {
	it("says nothing until the environment is known", () => {
		const { container } = render(<EnvironmentNote />, { wrapper: UiKitTestProviders });

		expect(container.textContent).toBe("");
	});

	it("marks production, where rule changes wait for approval", () => {
		answer.current = { environment: "production", approvalsRequired: true };
		render(<EnvironmentNote />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("production").closest('[data-tone="danger"]')).not.toBeNull();
		expect(screen.getByText(/wait for someone else's approval/u)).toBeTruthy();
	});

	it("names another environment plainly, where rule changes apply at once", () => {
		answer.current = { environment: "staging", approvalsRequired: false };
		render(<EnvironmentNote />, { wrapper: UiKitTestProviders });

		expect(screen.getByText("staging").closest('[data-tone="info"]')).not.toBeNull();
		expect(screen.getByText(/Rule changes apply at once here/u)).toBeTruthy();
	});
});
