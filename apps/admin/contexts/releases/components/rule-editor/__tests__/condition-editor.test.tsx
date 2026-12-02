// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ConditionAttributeSchema, type ConditionAttribute, type ConditionInput } from "@workspace/shared";
import { chooseOption } from "@workspace/ui/testing/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConditionEditor, emptyCondition, epochFromLocal, listChoicesOf, localFromEpoch, withListValues } from "@/contexts/releases/components/rule-editor/condition-editor";
import { installJsdomUiShims } from "@/testing/jsdom-ui-shims";

const GROUP_KEYS: readonly string[] = ["staff", "beta"];

/** Hears every condition the editor hands back, the latest last. */
const changes = vi.fn<(condition: ConditionInput) => void>();

/** The editor as a form holds it: each change becomes the condition it shows next. */
function Harness({ initial, groupKeys = GROUP_KEYS }: { readonly initial: ConditionInput; readonly groupKeys?: readonly string[] }): React.JSX.Element {
	const [condition, setCondition] = React.useState<ConditionInput>(initial);
	const handleChange = React.useCallback((next: ConditionInput): void => {
		changes(next);
		setCondition(next);
	}, []);
	return <ConditionEditor id="condition" condition={condition} groupKeys={groupKeys} onChange={handleChange} />;
}

function renderEditor(attribute: ConditionAttribute, groupKeys: readonly string[] = GROUP_KEYS): void {
	render(<Harness initial={emptyCondition(attribute, groupKeys.at(0) ?? "")} groupKeys={groupKeys} />, { wrapper: UiKitTestProviders });
}

function latest(): ConditionInput | undefined {
	return changes.mock.lastCall?.at(0);
}

afterEach((): void => {
	cleanup();
	changes.mockReset();
});

describe("emptyCondition", () => {
	it("starts every attribute as a condition its editor can show", () => {
		for (const attribute of ConditionAttributeSchema.options) {
			expect(emptyCondition(attribute, "staff").attribute).toBe(attribute);
		}
		expect(emptyCondition("FLAG_GROUP", "staff")).toEqual({ attribute: "FLAG_GROUP", operator: "IN_GROUP", groupKey: "staff" });
		expect(emptyCondition("TIME", "")).toEqual({ attribute: "TIME", from: null, until: null });
	});
});

describe("list values", () => {
	it("types ids and domains freely, and ticks the closed sets", () => {
		expect(listChoicesOf("USER_ID")).toEqual({ label: "Ids", options: null });
		expect(listChoicesOf("EMAIL_DOMAIN")).toEqual({ label: "Domains", options: null });
		expect(listChoicesOf("CUSTOMER_TIER").label).toBe("Tiers");
		expect(listChoicesOf("APP").label).toBe("Apps");
		expect(listChoicesOf("PLATFORM").label).toBe("Platforms");
		expect(listChoicesOf("LOCALE").label).toBe("Languages");
		expect(listChoicesOf("ENVIRONMENT").label).toBe("Environments");
	});

	it("keeps only the values each attribute's own set allows", () => {
		expect(withListValues({ attribute: "TENANT_ID", operator: "IN", values: [] }, ["a", "b"])).toEqual({ attribute: "TENANT_ID", operator: "IN", values: ["a", "b"] });
		expect(withListValues({ attribute: "APP", operator: "IN", values: [] }, ["web"])).toEqual({ attribute: "APP", operator: "IN", values: ["web"] });
		expect((): ConditionInput => withListValues({ attribute: "APP", operator: "IN", values: [] }, ["fax"])).toThrow();
		expect(withListValues({ attribute: "ENVIRONMENT", operator: "IN", values: [] }, ["staging"])).toEqual({ attribute: "ENVIRONMENT", operator: "IN", values: ["staging"] });
	});
});

describe("local times", () => {
	it("reads an empty or broken time as none, and writes none as empty", () => {
		expect(epochFromLocal("")).toBeNull();
		expect(epochFromLocal("not a time")).toBeNull();
		expect(localFromEpoch(null)).toBe("");
		const at = epochFromLocal("2026-11-23T09:30");
		expect(at === null ? null : localFromEpoch(at)).toBe("2026-11-23T09:30");
	});
});

describe("ConditionEditor", () => {
	installJsdomUiShims();

	it("splits typed ids into values, and switches the match to 'none of'", async () => {
		renderEditor("USER_ID");

		fireEvent.change(screen.getByLabelText("Ids"), { target: { value: "a1, b2  c3" } });
		expect(latest()).toEqual({ attribute: "USER_ID", operator: "IN", values: ["a1", "b2", "c3"] });

		await chooseOption("Match", "is none of");
		expect(latest()).toEqual({ attribute: "USER_ID", operator: "NOT_IN", values: ["a1", "b2", "c3"] });
	});

	it.each<ConditionAttribute>(["CUSTOMER_TIER", "APP", "PLATFORM", "LOCALE", "ENVIRONMENT"])("ticks %s values from its set", (attribute) => {
		renderEditor(attribute);

		const [first] = screen.getAllByRole("checkbox");
		if (first === undefined) {
			throw new Error(`${attribute} offers nothing to tick`);
		}
		fireEvent.click(first);

		expect(latest()).toMatchObject({ attribute, operator: "IN" });
		expect(latest()).toHaveProperty("values", [expect.any(String)]);
	});

	it("turns the staff condition off and on", () => {
		renderEditor("PLATFORM_STAFF");

		fireEvent.click(screen.getByRole("switch", { name: "Is platform staff" }));

		expect(latest()).toEqual({ attribute: "PLATFORM_STAFF", is: false });
	});

	it("asks whether the person lacks a permission, and which", async () => {
		renderEditor("PERMISSION");

		await chooseOption("The person", "lacks");
		expect(latest()).toMatchObject({ operator: "LACKS" });
		await chooseOption("Action", "UPDATE");
		expect(latest()).toMatchObject({ permission: { action: "UPDATE", resource: "ADMIN_DASHBOARD" } });
		await chooseOption("Resource", "REWARD");
		expect(latest()).toMatchObject({ permission: { action: "UPDATE", resource: "REWARD" } });
	});

	it("compares the app version below or at least a version typed", async () => {
		renderEditor("APP_VERSION");

		await chooseOption("Version", "below");
		fireEvent.change(screen.getByLabelText("App version"), { target: { value: "2.1.0" } });

		expect(latest()).toEqual({ attribute: "APP_VERSION", operator: "BELOW", version: "2.1.0" });
	});

	it("names a group, or keeps the empty one when there are no groups yet", async () => {
		renderEditor("FLAG_GROUP");

		await chooseOption("Match", "not in the group");
		await chooseOption("Group", "beta");
		expect(latest()).toEqual({ attribute: "FLAG_GROUP", operator: "NOT_IN_GROUP", groupKey: "beta" });
		cleanup();

		renderEditor("FLAG_GROUP", []);
		expect(screen.getByLabelText("Group")).toBeTruthy();
	});

	it("limits a time window from either end, and clears one", () => {
		renderEditor("TIME");

		fireEvent.change(screen.getByLabelText("From (empty: no start)"), { target: { value: "2026-11-23T09:00" } });
		fireEvent.change(screen.getByLabelText("Until (empty: no end)"), { target: { value: "2026-11-30T18:00" } });
		expect(latest()).toEqual({ attribute: "TIME", from: epochFromLocal("2026-11-23T09:00"), until: epochFromLocal("2026-11-30T18:00") });

		fireEvent.change(screen.getByLabelText("From (empty: no start)"), { target: { value: "" } });
		expect(latest()).toMatchObject({ from: null });
	});
});
