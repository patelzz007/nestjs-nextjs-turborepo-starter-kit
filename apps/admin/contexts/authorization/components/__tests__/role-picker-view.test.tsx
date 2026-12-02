// @vitest-environment jsdom
// The role picker on screen (role-picker.test.ts covers which roles it offers): picking a role reports its id and
// keeps its name in the box once the next search no longer matches it.
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

import { RolePicker } from "../role-picker";

interface RoleRow {
	readonly id: string;
	readonly name: string;
	readonly kind: "PLATFORM" | "TEMPLATE";
}

const SUPPORT: RoleRow = { id: "0193f2c4-0000-7000-8000-0000000000e1", name: "Support", kind: "PLATFORM" };

/** The roles the current search answers with. */
let answered: readonly RoleRow[];

function rolesList(): object {
	return { data: { data: answered }, isFetching: false, isError: false };
}

vi.mock("@workspace/client/lib/contexts/identity", () => ({ useAuth: (): object => ({ api: { admin: { roles: { list: { useQuery: rolesList } } } } }) }));

const NONE_EXCLUDED: ReadonlySet<string> = new Set<string>();

/** The picker inside a form that keeps the chosen id, as its callers do. */
function ControlledRolePicker({ onChange }: { readonly onChange: (roleId: string) => void }): React.JSX.Element {
	const [value, setValue] = React.useState<string>("");
	const handleChange = React.useCallback(
		(roleId: string): void => {
			setValue(roleId);
			onChange(roleId);
		},
		[onChange],
	);
	return <RolePicker id="role" value={value} onChange={handleChange} excludedRoleIds={NONE_EXCLUDED} enabled />;
}

function field(): HTMLInputElement {
	const input = screen.getByPlaceholderText("Search roles…");
	if (!(input instanceof HTMLInputElement)) {
		throw new Error("the picker's field is an input");
	}
	return input;
}

beforeEach((): void => {
	answered = [SUPPORT];
});

afterEach((): void => {
	cleanup();
});

describe("RolePicker", () => {
	installJsdomUiShims();

	it("reports the role picked, and keeps its name once the search no longer matches it", () => {
		const onChange = vi.fn<(roleId: string) => void>();
		const { rerender } = render(<ControlledRolePicker onChange={onChange} />, { wrapper: UiKitTestProviders });

		act((): void => {
			fireEvent.keyDown(field(), { key: "ArrowDown" });
		});
		act((): void => {
			fireEvent.click(screen.getByRole("option", { name: "Support" }));
		});
		expect(onChange).toHaveBeenLastCalledWith(SUPPORT.id);

		answered = [];
		rerender(<ControlledRolePicker onChange={onChange} />);
		expect(field().value).toBe("Support");
	});
});
