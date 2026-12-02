// @vitest-environment jsdom
// The ⌘K palette's client-only loader: nothing while its chunk loads, then the palette with the props it was given.
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CommandPaletteProps } from "@/components/layout/command-palette";

import AdminCommandPaletteClientOnly from "../command-palette.client-only";

function PaletteStub({ open }: CommandPaletteProps): React.JSX.Element {
	return <div role="dialog">{open === true ? "Palette open" : "Palette closed"}</div>;
}

vi.mock("@/components/layout/command-palette", () => ({ CommandPalette: PaletteStub }));

afterEach((): void => {
	cleanup();
});

describe("AdminCommandPaletteClientOnly", () => {
	it("draws nothing while the palette loads, then the palette with its props", async () => {
		const { container } = render(<AdminCommandPaletteClientOnly open setOpen={vi.fn<(open: boolean) => void>()} />);
		expect(container.textContent).toBe("");

		expect((await screen.findByRole("dialog")).textContent).toBe("Palette open");
	});
});
