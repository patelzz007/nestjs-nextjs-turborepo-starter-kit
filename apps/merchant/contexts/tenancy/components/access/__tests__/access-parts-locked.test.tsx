// @vitest-environment jsdom
// A locked permission must report no toggle even when an event does reach it — the checklist does not rely on the
// kit checkbox swallowing events while disabled. The checkbox here is a plain button that always reports.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PermissionPair } from "@workspace/shared";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

interface AlwaysReportingCheckboxProps {
	readonly id: string;
	readonly checked: boolean;
	readonly onCheckedChange: (next: boolean) => void;
}

/** A checkbox that reports every click, disabled or not. */
function AlwaysReportingCheckbox({ id, checked, onCheckedChange }: AlwaysReportingCheckboxProps): React.JSX.Element {
	const handleClick = React.useCallback((): void => {
		onCheckedChange(!checked);
	}, [checked, onCheckedChange]);
	return (
		<button type="button" id={id} onClick={handleClick}>
			toggle {id}
		</button>
	);
}

vi.mock("@workspace/ui/components/checkbox", () => ({ Checkbox: AlwaysReportingCheckbox }));

function isKyb(permission: PermissionPair): boolean {
	return permission.resource === "KYB";
}

const { PermissionChecklist } = await import("@/contexts/tenancy/components/access/access-parts");

afterEach((): void => {
	cleanup();
});

describe("PermissionChecklist: a locked permission", () => {
	it("reports nothing for an event that reaches a locked permission, and still reports an open one", () => {
		const onToggle = vi.fn<(permission: PermissionPair, checked: boolean) => void>();
		render(<PermissionChecklist idPrefix="x" selected={[]} onToggle={onToggle} isLocked={isKyb} />);

		for (const button of screen.getAllByRole("button")) {
			fireEvent.click(button);
		}

		expect(onToggle).toHaveBeenCalled();
		expect(onToggle.mock.calls.filter(([permission]) => permission.resource === "KYB")).toEqual([]);
	});
});
