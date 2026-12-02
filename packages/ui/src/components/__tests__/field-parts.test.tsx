// @vitest-environment jsdom
// The field layout parts. A group, content and title render their slots; a separator draws its label only when it
// has one. An error shows its children, or a form library's errors: one message alone, several (duplicates dropped,
// message-less entries skipped) as a list, and nothing for none.
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { FieldContent, FieldError, FieldGroup, FieldSeparator, FieldTitle } from "../field";

afterEach((): void => {
	cleanup();
});

describe("field parts", () => {
	it("renders the layout parts, and a separator's label only when it has one", (): void => {
		render(
			<FieldGroup data-testid="group">
				<FieldContent data-testid="content">
					<FieldTitle>Notifications</FieldTitle>
				</FieldContent>
				<FieldSeparator data-testid="bare" />
				<FieldSeparator data-testid="labelled">or</FieldSeparator>
			</FieldGroup>,
		);
		expect(screen.getByTestId("group").dataset.slot).toBe("field-group");
		expect(screen.getByTestId("content").dataset.slot).toBe("field-content");
		expect(screen.getByText("Notifications").dataset.slot).toBe("field-label");
		expect(screen.getByTestId("bare").querySelector("[data-slot=field-separator-content]")).toBeNull();
		expect(screen.getByTestId("labelled").querySelector("[data-slot=field-separator-content]")?.textContent).toBe("or");
	});

	it("shows its children, one message alone, several as a list, and nothing for none", (): void => {
		const { rerender } = render(<FieldError>Required</FieldError>);
		expect(screen.getByRole("alert").textContent).toBe("Required");

		rerender(<FieldError errors={[{ message: "Too short" }, { message: "Too short" }]} />);
		expect(screen.getByRole("alert").textContent).toBe("Too short");

		rerender(<FieldError errors={[{ message: "Too short" }, undefined, { message: "No digits" }]} />);
		expect(screen.getAllByRole("listitem").map((item: HTMLElement): string => item.textContent)).toEqual(["Too short", "No digits"]);

		rerender(<FieldError errors={[]} />);
		expect(screen.queryByRole("alert")).toBeNull();
		rerender(<FieldError errors={[{}]} />);
		expect(screen.queryByRole("alert")).toBeNull();
	});
});
