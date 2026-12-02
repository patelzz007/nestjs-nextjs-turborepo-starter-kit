// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@workspace/ui/components/select";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { chooseOption } from "@/testing/select";

const ITEMS = [
	{ value: "a", label: "Apple" },
	{ value: "b", label: "Banana" },
];

afterEach((): void => {
	cleanup();
});

describe("chooseOption", () => {
	it("opens the labelled select and picks the named option", async () => {
		const onValueChange = vi.fn<(value: string | null) => void>();
		render(
			<>
				<label htmlFor="fruit">Fruit</label>
				<Select items={ITEMS} value="a" onValueChange={onValueChange}>
					<SelectTrigger id="fruit">
						<SelectValue />
					</SelectTrigger>
					<SelectContent>
						{ITEMS.map((item) => (
							<SelectItem key={item.value} value={item.value}>
								{item.label}
							</SelectItem>
						))}
					</SelectContent>
				</Select>
			</>,
			{ wrapper: UiKitTestProviders },
		);

		await chooseOption("Fruit", "Banana");

		expect(onValueChange.mock.calls.map(([value]) => value)).toEqual(["b"]);
		expect(screen.getByLabelText("Fruit")).toBeTruthy();
	});
});
