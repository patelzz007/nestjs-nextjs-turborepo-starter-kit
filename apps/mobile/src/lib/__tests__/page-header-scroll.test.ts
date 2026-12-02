import { makeMutable, type ScrollEvent } from "react-native-reanimated";

import { headerProgressOf, headerScrollPositionOf, PAGE_HEADER_SYNC_TIMING, pageScrollFollower } from "../page-header-scroll";

describe("headerProgressOf", () => {
	it("runs from expanded at the top to collapsed after the subtitle line's height", () => {
		expect(headerProgressOf(0, 36)).toBe(0);
		expect(headerProgressOf(18, 36)).toBe(0.5);
		expect(headerProgressOf(36, 36)).toBe(1);
		expect(headerProgressOf(400, 36)).toBe(1);
	});

	it("stays expanded above the top, and never divides by an unmeasured line", () => {
		expect(headerProgressOf(-40, 36)).toBe(0);
		expect(headerProgressOf(0, 0)).toBe(0);
		expect(headerProgressOf(5, 0)).toBe(1);
	});
});

describe("headerScrollPositionOf", () => {
	it("is the scroll offset, but never above the top (a pull to refresh keeps the header expanded)", () => {
		expect(headerScrollPositionOf(120)).toBe(120);
		expect(headerScrollPositionOf(-64)).toBe(0);
	});
});

describe("pageScrollFollower", () => {
	function scrolledTo(y: number): ScrollEvent {
		return {
			eventName: "onScroll",
			contentOffset: { x: 0, y },
			contentInset: { top: 0, left: 0, bottom: 0, right: 0 },
			contentSize: { width: 390, height: 2_000 },
			layoutMeasurement: { width: 390, height: 800 },
			zoomScale: 1,
		};
	}

	it("keeps the screen's position, and hands it to the header only while the screen is focused in the shell", () => {
		const position = makeMutable(0);
		const focused = makeMutable(false);
		const header = { scrollY: makeMutable(0), collapseDistance: makeMutable(36) };

		pageScrollFollower(position, focused, header)(scrolledTo(120));
		expect(position.get()).toBe(120);
		expect(header.scrollY.get()).toBe(0);

		focused.set(true);
		pageScrollFollower(position, focused, header)(scrolledTo(-40));
		expect(position.get()).toBe(0);
		pageScrollFollower(position, focused, header)(scrolledTo(80));
		expect(header.scrollY.get()).toBe(80);
	});

	it("only keeps the position outside the shell", () => {
		const position = makeMutable(0);

		pageScrollFollower(position, makeMutable(true), null)(scrolledTo(64));

		expect(position.get()).toBe(64);
	});
});

describe("PAGE_HEADER_SYNC_TIMING", () => {
	it("catches the header up quickly with a newly focused page", () => {
		expect(PAGE_HEADER_SYNC_TIMING.duration).toBe(220);
	});
});
