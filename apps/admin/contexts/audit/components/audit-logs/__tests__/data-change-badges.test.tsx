// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { DataChangeActorKindSchema, DataChangeOperationSchema } from "@workspace/shared";
import { afterEach, describe, expect, it } from "vitest";

import { DATA_CHANGE_ACTOR_KIND_LABELS, DATA_CHANGE_OPERATION_LABELS } from "@/lib/data-table/enum-filter-options";

import { DataChangeActorCell, DataChangeActorKindBadge, DataChangeOperationBadge } from "../data-change-badges";

afterEach((): void => {
	cleanup();
});

describe("DataChangeOperationBadge", () => {
	it.each(DataChangeOperationSchema.options)("labels %s", (operation) => {
		render(<DataChangeOperationBadge operation={operation} />);

		expect(screen.getByText(DATA_CHANGE_OPERATION_LABELS[operation])).toBeTruthy();
	});

	it("colours a delete differently from an insert", () => {
		const { container, rerender } = render(<DataChangeOperationBadge operation="INSERT" />);
		const insertClass: string = container.firstElementChild?.className ?? "";

		rerender(<DataChangeOperationBadge operation="DELETE" />);

		expect(container.firstElementChild?.className).not.toBe(insertClass);
	});
});

describe("DataChangeActorCell", () => {
	type ActorEntry = Parameters<typeof DataChangeActorCell>[0]["entry"];
	const NOBODY: ActorEntry = { actorKind: "UNATTRIBUTED", actor: null, apiKeyId: null, systemOperation: null, databaseRole: "app_user" };

	it("names a user by full name and email, or by id when the account has neither", () => {
		const { rerender } = render(<DataChangeActorCell entry={{ ...NOBODY, actorKind: "USER", actor: { id: "u-1", fullName: "Jane Doe", email: "jane@example.com" } }} />);
		expect(screen.getByText("Jane Doe")).toBeTruthy();
		expect(screen.getByText("jane@example.com")).toBeTruthy();

		rerender(<DataChangeActorCell entry={{ ...NOBODY, actorKind: "USER", actor: { id: "u-gone", fullName: null, email: null } }} />);
		expect(screen.getByText("u-gone")).toBeTruthy();
	});

	it("shows an API key, a system job, and the database role of an unattributed change", () => {
		const { rerender } = render(<DataChangeActorCell entry={{ ...NOBODY, actorKind: "API_KEY", apiKeyId: "key-1" }} />);
		expect(screen.getByText("key-1")).toBeTruthy();

		rerender(<DataChangeActorCell entry={{ ...NOBODY, actorKind: "SYSTEM", systemOperation: "nightly-tier-review" }} />);
		expect(screen.getByText("nightly-tier-review")).toBeTruthy();

		rerender(<DataChangeActorCell entry={NOBODY} />);
		expect(screen.getByText("as app_user")).toBeTruthy();
	});
});

describe("DataChangeActorKindBadge", () => {
	it.each(DataChangeActorKindSchema.options)("labels %s", (actorKind) => {
		render(<DataChangeActorKindBadge actorKind={actorKind} />);

		expect(screen.getByText(DATA_CHANGE_ACTOR_KIND_LABELS[actorKind])).toBeTruthy();
	});
});
