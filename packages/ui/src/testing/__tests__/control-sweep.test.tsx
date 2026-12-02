// @vitest-environment jsdom
// The control sweep itself. Every image is reported loaded, then failed. A control that leaves the page while the
// sweep is still walking it is skipped, not touched. Escape goes to whatever holds focus, or to the page when nothing
// does.
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { sweepEveryControl } from "../control-sweep";

type ImageState = "waiting" | "loaded" | "failed";

/** An image that says what the network last told it. */
function ReportingImage(): React.JSX.Element {
	const [state, setState] = React.useState<ImageState>("waiting");
	const handleLoad = React.useCallback((): void => {
		setState("loaded");
	}, []);
	const handleError = React.useCallback((): void => {
		setState("failed");
	}, []);
	return (
		<figure>
			<img alt="Portrait" src="https://cdn.example.com/portrait.webp" onLoad={handleLoad} onError={handleError} />
			<figcaption>{state}</figcaption>
		</figure>
	);
}

/** Three buttons: resting the mouse on the first takes the second off the page, and counts what reached the second. */
function VanishingPair({ onSecondHovered }: { readonly onSecondHovered: () => void }): React.JSX.Element {
	const [showSecond, setShowSecond] = React.useState(true);
	const handleFirstEnter = React.useCallback((): void => {
		setShowSecond(false);
	}, []);
	return (
		<div>
			<button type="button" onMouseEnter={handleFirstEnter}>
				First
			</button>
			{showSecond ? (
				<button type="button" onMouseEnter={onSecondHovered}>
					Second
				</button>
			) : null}
			{/* The last control walked with the keyboard: it keeps focus to the end. */}
			<button type="button">Third</button>
		</div>
	);
}

/** Records the key that reaches the page. */
function recordEscape(escapes: string[]): (event: KeyboardEvent) => void {
	return (event: KeyboardEvent): void => {
		if (event.key === "Escape" && event.target instanceof HTMLElement) {
			escapes.push(event.target.tagName);
		}
	};
}

beforeEach((): void => {
	vi.useFakeTimers();
});

afterEach((): void => {
	cleanup();
	vi.useRealTimers();
});

describe("sweepEveryControl", () => {
	it("reports every image loaded, then failed, and sends Escape to the page when nothing holds focus", async (): Promise<void> => {
		const escapes: string[] = [];
		const listener = recordEscape(escapes);
		document.addEventListener("keydown", listener);
		render(<ReportingImage />);

		await sweepEveryControl();

		document.removeEventListener("keydown", listener);
		expect(screen.getByText("failed")).toBeDefined();
		expect(escapes).toStrictEqual(["BODY"]);
	});

	it("skips a control that left the page mid-sweep, and sends Escape to the control holding focus", async (): Promise<void> => {
		const escapes: string[] = [];
		const listener = recordEscape(escapes);
		document.addEventListener("keydown", listener);
		const onSecondHovered = vi.fn<() => void>();
		render(<VanishingPair onSecondHovered={onSecondHovered} />);

		await sweepEveryControl();

		document.removeEventListener("keydown", listener);
		expect(screen.queryByRole("button", { name: "Second" })).toBeNull();
		expect(onSecondHovered).not.toHaveBeenCalled();
		expect(escapes).toStrictEqual(["BUTTON"]);
	});
});
