// The carousel's less-travelled paths: moving on from a copy before its scroll report came, scroll reports while
// on a copy (both axes), a swipe that settles before the pager is measured or on the copy of the slide already
// shown, a vertical pager with a peek, and a slide that is plain text.
import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";
import { Text } from "react-native";

import { Carousel, carouselGapOf, type CarouselProps, carouselSlideMetrics } from "../carousel";

const PAGE = 300;
/** How far the next slide shows past the current one. */
const PEEK = 24;
const TITLES: readonly string[] = ["Welcome", "Rewards", "Security"];
/** A looping pager has the last slide's copy in front: every slide sits one place along. */
const LEAD = 1;
const ORIENTATIONS: readonly ("horizontal" | "vertical")[] = ["horizontal", "vertical"];

function slides(): React.JSX.Element[] {
	return TITLES.map((title: string): React.JSX.Element => <Text key={title}>{title}</Text>);
}

/** A screen that owns the carousel's slide and lets the carousel change it. */
function OwnedCarousel(props: Partial<CarouselProps>): React.JSX.Element {
	const [index, setIndex] = React.useState(0);
	return (
		<Carousel index={index} onChange={setIndex} loop showControls testID="carousel" {...props}>
			{slides()}
		</Carousel>
	);
}

/** Measures the carousel: a vertical one measures its pager (the column it scrolls), a horizontal one itself. */
async function layOut(vertical = false): Promise<void> {
	await fireEvent(screen.getByTestId(vertical ? "carousel-pager" : "carousel"), "layout", { nativeEvent: { layout: { width: PAGE, height: PAGE, x: 0, y: 0 } } });
}

function offset(at: number, vertical = false): { nativeEvent: { contentOffset: { x: number; y: number } } } {
	return { nativeEvent: { contentOffset: vertical ? { x: 0, y: at } : { x: at, y: 0 } } };
}

describe("Carousel edges", () => {
	it("swaps off a copy first when a dot is pressed before the wrap's scroll report came, wrapping either way", async () => {
		await render(<OwnedCarousel />);
		await layOut();

		await fireEvent.press(screen.getByRole("button", { name: "Previous slide" }));
		await fireEvent.press(screen.getByRole("button", { name: "Slide 2 of 3" }));
		expect(screen.getByRole("button", { name: "Slide 2 of 3" })).toBeSelected();

		await fireEvent.press(screen.getByRole("button", { name: "Slide 3 of 3" }));
		await fireEvent.press(screen.getByRole("button", { name: "Next slide" }));
		await fireEvent.press(screen.getByRole("button", { name: "Slide 2 of 3" }));
		expect(screen.getByRole("button", { name: "Slide 2 of 3" })).toBeSelected();
	});

	it.each(ORIENTATIONS)("swaps a copy for its slide as the scroll reports reach it (%s)", async (orientation) => {
		await render(<OwnedCarousel orientation={orientation} />);
		await layOut(orientation === "vertical");
		await fireEvent.press(screen.getByRole("button", { name: "Previous slide" }));

		await fireEvent.scroll(screen.getByTestId("carousel-pager"), offset(0, orientation === "vertical"));

		expect(screen.getByRole("button", { name: "Slide 3 of 3" })).toBeSelected();
	});

	it("loops without a test id", async () => {
		await render(
			<Carousel index={0} onChange={jest.fn()} loop>
				{slides()}
			</Carousel>,
		);

		expect(screen.getByRole("button", { name: "Slide 2 of 3" })).toBeOnTheScreen();
	});

	it("ignores a swipe that settles before the pager is measured, and one that settles on the copy of the slide shown", async () => {
		const onChange = jest.fn();
		await render(
			<Carousel index={0} onChange={onChange} loop testID="carousel">
				{slides()}
			</Carousel>,
		);
		await fireEvent(screen.getByTestId("carousel-pager"), "momentumScrollEnd", offset(PAGE));
		await layOut();
		await fireEvent(screen.getByTestId("carousel-pager"), "momentumScrollEnd", offset((TITLES.length + LEAD) * PAGE));

		expect(onChange).not.toHaveBeenCalled();
	});

	it("pads a vertical pager with a peek along its column, and leaves out bare text that is no slide", async () => {
		await render(
			<Carousel index={0} onChange={jest.fn()} orientation="vertical" peek={PEEK} align="center" testID="carousel">
				{["Plain words", ...slides()]}
			</Carousel>,
		);
		await layOut(true);

		const { inset } = carouselSlideMetrics(PAGE, PEEK, carouselGapOf(PEEK, undefined), 1, "center");
		expect(screen.getByTestId("carousel-pager")).toHaveProp("contentContainerStyle", expect.objectContaining({ paddingVertical: inset }));
		expect(screen.queryByText("Plain words")).toBeNull();
		expect(screen.getByRole("button", { name: "Slide 3 of 3" })).toBeOnTheScreen();
	});
});
