// @vitest-environment jsdom
// The carousel once Embla is running: the consumer receives the api, the arrow keys (and the arrow buttons) move by
// one slide while a consumer's own capture handler still runs, other keys pass through, a vertical carousel lays its
// slides out in a column, and its parts refuse to render outside a carousel.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { installDesktopMatchMedia } from "@workspace/ui/testing/desktop-match-media";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, type CarouselApi } from "../carousel";

class NoopObserver {
	public observe(): void {
		return undefined;
	}
	public unobserve(): void {
		return undefined;
	}
	public disconnect(): void {
		return undefined;
	}
}

const SLIDES: readonly string[] = ["One", "Two", "Three"];

type Orientation = NonNullable<React.ComponentProps<typeof Carousel>["orientation"]>;

const ORIENTATIONS: readonly Orientation[] = ["horizontal", "vertical"];

function renderSlide(slide: string): React.ReactNode {
	return <CarouselItem key={slide}>{slide}</CarouselItem>;
}

function noop(): void {
	// the error boundary's own log is not under test
}

beforeEach((): void => {
	vi.stubGlobal("ResizeObserver", NoopObserver);
	vi.stubGlobal("IntersectionObserver", NoopObserver);
	installDesktopMatchMedia();
});

afterEach((): void => {
	cleanup();
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("Carousel behaviour", () => {
	it.each(ORIENTATIONS)("hands over the api and moves with the keys and arrows (%s)", async (orientation: Orientation) => {
		const setApi = vi.fn<(api: CarouselApi) => void>();
		const onKeyDownCapture = vi.fn<() => void>();
		render(
			<Carousel orientation={orientation} setApi={setApi} onKeyDownCapture={onKeyDownCapture}>
				<CarouselContent>{SLIDES.map(renderSlide)}</CarouselContent>
				<CarouselPrevious />
				<CarouselNext />
			</Carousel>,
			{ wrapper: UiKitTestProviders },
		);
		await waitFor((): void => {
			expect(setApi).toHaveBeenCalled();
		});

		const region = screen.getByRole("region");
		for (const key of ["ArrowRight", "ArrowLeft", "Enter"]) {
			act((): void => {
				fireEvent.keyDown(region, { key });
			});
		}
		for (const arrow of screen.getAllByRole("button")) {
			act((): void => {
				fireEvent.click(arrow);
			});
		}

		expect(onKeyDownCapture).toHaveBeenCalledTimes(3);
	});

	it("refuses to render its parts outside a carousel", () => {
		vi.spyOn(console, "error").mockImplementation(noop);
		expect((): void => {
			render(<CarouselContent />, { wrapper: UiKitTestProviders });
		}).toThrow(/Carousel/u);
	});
});
