// @vitest-environment jsdom
// The agent token dialog, shown once after registering or rotating a server: the token and the start command each
// copy to the clipboard and say so, and Done closes the dialog.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { OpsServerCredentials } from "@workspace/shared";
import { toastMessage } from "@workspace/ui/components/toast";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";
import { serverDetail } from "@/testing/ops-fixtures";

import { AgentCredentials } from "../agent-credentials";

const CREDENTIALS: OpsServerCredentials = {
	server: serverDetail({ name: "web-02" }),
	agentToken: "opsagent_secret-token",
	installCommand: "OPS_AGENT_TOKEN=opsagent_secret-token ops-agent start",
};

afterEach((): void => {
	cleanup();
	vi.restoreAllMocks();
});

describe("AgentCredentials", () => {
	installJsdomUiShims();

	it("copies the token and the start command, saying so each time, and closes on Done", async () => {
		const copied = vi.spyOn(toastMessage, "success");
		const onClose = vi.fn<() => void>();
		render(<AgentCredentials credentials={CREDENTIALS} onClose={onClose} />, { wrapper: UiKitTestProviders });

		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Copy" }));
			await Promise.resolve();
		});
		await expect(navigator.clipboard.readText()).resolves.toBe(CREDENTIALS.agentToken);
		await act(async (): Promise<void> => {
			fireEvent.click(screen.getByRole("button", { name: "Copy command" }));
			await Promise.resolve();
		});
		await expect(navigator.clipboard.readText()).resolves.toBe(CREDENTIALS.installCommand);
		expect(copied).toHaveBeenCalledTimes(2);

		fireEvent.click(screen.getByRole("button", { name: "Done" }));
		expect(onClose).toHaveBeenCalledTimes(1);
	});
});
