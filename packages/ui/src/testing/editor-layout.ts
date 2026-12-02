// Test-only: jsdom does no layout, but the rich-text editor scrolls the selection into view after inserting a block,
// which asks for the selection's rectangles. An empty list is what a browser gives for something not laid out.

const EMPTY_RECTS: DOMRectList = { length: 0, item: (): null => null, [Symbol.iterator]: (): ArrayIterator<DOMRect> => new Array<DOMRect>().values() };

function noRects(): DOMRectList {
	return EMPTY_RECTS;
}

function zeroRect(): DOMRect {
	return new DOMRect(0, 0, 0, 0);
}

const LAYOUT: readonly [object, string, () => DOMRectList | DOMRect][] = [
	[Element.prototype, "getClientRects", noRects],
	[Range.prototype, "getClientRects", noRects],
	[Range.prototype, "getBoundingClientRect", zeroRect],
];

/** Gives elements and ranges empty layout rectangles; call the returned function to put the originals back. */
export function installEditorLayout(): () => void {
	const originals = LAYOUT.map(([target, name]): PropertyDescriptor | undefined => Object.getOwnPropertyDescriptor(target, name));
	for (const [target, name, value] of LAYOUT) {
		Object.defineProperty(target, name, { configurable: true, writable: true, value });
	}
	return (): void => {
		LAYOUT.forEach(([target, name], index): void => {
			const original = originals.at(index);
			if (original === undefined) {
				Reflect.deleteProperty(target, name);
			} else {
				Object.defineProperty(target, name, original);
			}
		});
	};
}
