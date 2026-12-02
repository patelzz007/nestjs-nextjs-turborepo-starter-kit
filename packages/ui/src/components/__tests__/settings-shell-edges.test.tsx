// @vitest-environment jsdom
// The settings shell's quieter drawings. A section's icon is tinted only while it is open. A closed section's waiting
// count is muted. A section header with no action draws no action slot.
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";

import { SettingsSectionHeader, SettingsShell, type SettingsLinkProps, type SettingsNavGroup } from "@workspace/ui/components/settings-shell";

afterEach((): void => {
	cleanup();
});

const GROUPS: readonly SettingsNavGroup[] = [
	{
		id: "workspace",
		label: "Workspace",
		items: [
			{ id: "profile", label: "Business profile", href: "/settings", icon: <svg data-testid="profile-icon" /> },
			{ id: "team", label: "Team & permissions", href: "/settings/team", icon: <svg data-testid="team-icon" />, badge: 3 },
		],
	},
];

function TestLink({ href, children, ...props }: SettingsLinkProps & { readonly href: string }): React.JSX.Element {
	return (
		<a href={href} {...props}>
			{children}
		</a>
	);
}

function renderLink(href: string): React.ReactElement<SettingsLinkProps> {
	return <TestLink href={href} />;
}

function iconSlotOf(testId: string): string {
	return screen.getByTestId(testId).parentElement?.className ?? "";
}

describe("SettingsShell nav icons and counts", () => {
	it("tints the open section's icon and mutes a closed section's icon and count", () => {
		render(
			<SettingsShell title="Settings" description="d" groups={GROUPS} activeItemId="profile" renderLink={renderLink} navLabel="Sections">
				<p>body</p>
			</SettingsShell>,
		);

		expect(iconSlotOf("profile-icon")).toContain("text-primary");
		expect(iconSlotOf("team-icon")).toContain("text-muted-foreground");
		expect(screen.getByText("3").className).toContain("bg-muted");
	});
});

describe("SettingsSectionHeader without an action", () => {
	it("draws only the title and description", () => {
		const { container } = render(<SettingsSectionHeader title="Billing" description="What you pay." />);

		expect(screen.getByRole("heading", { level: 2, name: "Billing" })).toBeTruthy();
		expect(container.firstElementChild?.childElementCount).toBe(1);
	});
});
