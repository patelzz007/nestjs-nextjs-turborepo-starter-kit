import { afterEach, describe, expect, it } from "vitest";

import { desktopMediaQueryList, everyQueryMediaQueryList, installDesktopMatchMedia, installEveryQueryMatchMedia } from "../desktop-match-media";

const original = globalThis.matchMedia;

afterEach(() => {
	globalThis.matchMedia = original;
});

describe("desktopMediaQueryList", () => {
	it("matches the desktop breakpoint only, never a max-width or reduced-motion query", () => {
		expect(desktopMediaQueryList("(min-width: 1024px)").matches).toBe(true);
		expect(desktopMediaQueryList("(min-width: 1024px) and (max-width: 1279px)").matches).toBe(false);
		expect(desktopMediaQueryList("(max-width: 767px)").matches).toBe(false);
		expect(desktopMediaQueryList("(prefers-reduced-motion: reduce)").matches).toBe(false);
		expect(desktopMediaQueryList("(min-width: 1024px)").media).toBe("(min-width: 1024px)");
	});

	it("installs itself as the global matchMedia", () => {
		installDesktopMatchMedia();

		expect(globalThis.matchMedia("(min-width: 1024px)").matches).toBe(true);
	});

	it("takes the legacy listeners and never calls them, as nothing changes", () => {
		/* The two members the stub must implement to be a MediaQueryList. Code under test never calls them (they are
		   deprecated); this checks the stub's own implementation of them. */
		interface LegacyMediaQueryListeners {
			addListener: (listener: () => void) => void;
			removeListener: (listener: () => void) => void;
		}
		const legacy: LegacyMediaQueryListeners = desktopMediaQueryList("(min-width: 1024px)");
		let calls = 0;
		const listener = (): void => {
			calls += 1;
		};

		legacy.addListener(listener);
		legacy.removeListener(listener);

		expect(calls).toBe(0);
	});
});

describe("everyQueryMediaQueryList", () => {
	it("matches every query, keeping the query it was asked", () => {
		expect(everyQueryMediaQueryList("(max-width: 767px)").matches).toBe(true);
		expect(everyQueryMediaQueryList("(prefers-reduced-motion: reduce)").matches).toBe(true);
		expect(everyQueryMediaQueryList("(pointer: coarse)").media).toBe("(pointer: coarse)");
	});

	it("installs itself as the global matchMedia", () => {
		installEveryQueryMatchMedia();

		expect(globalThis.matchMedia("(max-width: 767px)").matches).toBe(true);
	});
});
