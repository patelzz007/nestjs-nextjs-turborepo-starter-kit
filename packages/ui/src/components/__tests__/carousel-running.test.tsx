// @vitest-environment jsdom
// Carousels once Embla is running. The arrows wake up when Embla reports it can scroll, and each one runs the
// consumer's own handler before it moves a slide. The image gallery's dots jump only once Embla is there, and the
// gallery reports the image Embla settles on.
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { installDesktopMatchMedia } from "@workspace/ui/testing/desktop-match-media";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Carousel, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious, type CarouselApi } from "../carousel";
import { ImageCarousel, type ImageCarouselImage } from "../image-carousel";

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
const SECOND = 1;

function renderSlide(slide: string): React.ReactNode {
	return <CarouselItem key={slide}>{slide}</CarouselItem>;
}

function photo(id: string): ImageCarouselImage {
	return { id, src: `https://cdn.example.com/${id}/uhd.webp`, sources: [{ width: 640, url: `https://cdn.example.com/${id}/thumbnail.webp` }] };
}

async function nextTask(): Promise<void> {
	await act(async (): Promise<void> => {
		await new Promise<void>((resolve): void => {
			setTimeout(resolve, 0);
		});
	});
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

describe("carousels with Embla running", () => {
	it("wakes the arrows when Embla can scroll, running the consumer's handler before each move", async (): Promise<void> => {
		const apis: NonNullable<CarouselApi>[] = [];
		function collect(api: CarouselApi): void {
			if (api !== undefined) {
				apis.push(api);
			}
		}
		const onPrevious = vi.fn<() => void>();
		const onNext = vi.fn<() => void>();
		render(
			<Carousel setApi={collect}>
				<CarouselContent>{SLIDES.map(renderSlide)}</CarouselContent>
				<CarouselPrevious onClick={onPrevious} />
				<CarouselNext onClick={onNext} />
			</Carousel>,
			{ wrapper: UiKitTestProviders },
		);
		await waitFor((): void => {
			expect(apis.length).toBeGreaterThan(0);
		});
		const api = apis.at(-1);
		if (api === undefined) {
			throw new Error("Embla never started");
		}
		vi.spyOn(api, "canScrollPrev").mockReturnValue(true);
		vi.spyOn(api, "canScrollNext").mockReturnValue(true);
		const scrollPrev = vi.spyOn(api, "scrollPrev");
		const scrollNext = vi.spyOn(api, "scrollNext");
		act((): void => {
			api.emit("select");
		});

		fireEvent.click(screen.getByRole("button", { name: "Previous slide" }));
		fireEvent.click(screen.getByRole("button", { name: "Next slide" }));

		expect(onPrevious).toHaveBeenCalledTimes(1);
		expect(onNext).toHaveBeenCalledTimes(1);
		expect(scrollPrev).toHaveBeenCalledTimes(1);
		expect(scrollNext).toHaveBeenCalledTimes(1);
	});

	it("jumps from a dot only once Embla is there, and reports the image it settles on", async (): Promise<void> => {
		const onSelectedIndexChange = vi.fn<(index: number) => void>();
		render(<ImageCarousel images={[photo("a"), photo("b"), photo("c")]} onSelectedIndexChange={onSelectedIndexChange} />, { wrapper: UiKitTestProviders });
		fireEvent.click(screen.getByRole("button", { name: "Show image 3" }));
		expect(onSelectedIndexChange).not.toHaveBeenCalled();

		await nextTask();
		fireEvent.click(screen.getByRole("button", { name: "Show image 2" }));

		await waitFor((): void => {
			expect(onSelectedIndexChange).toHaveBeenLastCalledWith(SECOND);
		});
	});
});
