// ============================================
// scroll-to-section.ts - scroll a page to one of its sections
// ============================================
// A section's position is only known once it is laid out, and only natively:
// it is measured against the scroller's content, then the scroller moves to it.
// Typed by what is used of each (a ScrollView and a View satisfy both), so the
// step is one function every screen shares and a test can drive with plain objects.

/** A laid-out view that can say where it sits inside another. */
export interface MeasurableSection<TNode> {
	measureLayout(relativeTo: TNode, onSuccess: (x: number, y: number) => void): void;
}

/** A scroller: the view its content is laid out in, and the move. */
export interface SectionScroller<TNode> {
	getInnerViewRef(): TNode | null;
	scrollTo(options: { readonly y: number; readonly animated: boolean }): void;
}

export interface ScrollToSectionOptions {
	/** Room left above the section, in pt (a pinned header's height). */
	readonly offset: number;
	readonly animated: boolean;
}

/** Scrolls to `section`, `offset` short of its top; nothing while either is not mounted or the content is not laid out. */
export function scrollToSection<TNode>(
	scroller: SectionScroller<TNode> | null | undefined,
	section: MeasurableSection<TNode> | null | undefined,
	{ offset, animated }: ScrollToSectionOptions,
): void {
	if (scroller === null || scroller === undefined || section === null || section === undefined) {
		return;
	}
	const content = scroller.getInnerViewRef();
	if (content === null) {
		return;
	}
	section.measureLayout(content, (_x: number, y: number): void => {
		scroller.scrollTo({ y: Math.max(y - offset, 0), animated });
	});
}
