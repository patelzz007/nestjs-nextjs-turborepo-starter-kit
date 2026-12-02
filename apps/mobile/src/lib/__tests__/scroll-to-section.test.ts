import { scrollToSection, type MeasurableSection, type SectionScroller } from "../scroll-to-section";

/** The scroller's content view, as the section measures against it. */
const CONTENT = { name: "content" };
type Content = typeof CONTENT;

/** A section laid out `top` pt down the content. */
function sectionAt(top: number): MeasurableSection<Content> & { readonly measuredAgainst: Content[] } {
	const measuredAgainst: Content[] = [];
	return {
		measuredAgainst,
		measureLayout: (relativeTo: Content, onSuccess: (x: number, y: number) => void): void => {
			measuredAgainst.push(relativeTo);
			onSuccess(0, top);
		},
	};
}

function scroller(content: Content | null = CONTENT): SectionScroller<Content> & { readonly scrollTo: jest.Mock } {
	return { getInnerViewRef: (): Content | null => content, scrollTo: jest.fn() };
}

describe("scrollToSection", () => {
	it("scrolls to the section, measured against the scroller's content, leaving the offset above it", () => {
		const page = scroller();
		const section = sectionAt(400);

		scrollToSection(page, section, { offset: 72, animated: false });

		expect(section.measuredAgainst).toStrictEqual([CONTENT]);
		expect(page.scrollTo).toHaveBeenCalledWith({ y: 328, animated: false });
	});

	it("never scrolls above the top for a section nearer to it than the offset", () => {
		const page = scroller();

		scrollToSection(page, sectionAt(20), { offset: 72, animated: true });

		expect(page.scrollTo).toHaveBeenCalledWith({ y: 0, animated: true });
	});

	it("does nothing while the scroller or the section is not mounted, or the content not laid out", () => {
		const page = scroller();
		const unlaid = scroller(null);
		const section = sectionAt(400);

		scrollToSection(null, section, { offset: 0, animated: true });
		scrollToSection(undefined, section, { offset: 0, animated: true });
		scrollToSection(page, null, { offset: 0, animated: true });
		scrollToSection(page, undefined, { offset: 0, animated: true });
		scrollToSection(unlaid, section, { offset: 0, animated: true });

		expect(section.measuredAgainst).toHaveLength(0);
		expect(page.scrollTo).not.toHaveBeenCalled();
		expect(unlaid.scrollTo).not.toHaveBeenCalled();
	});
});
