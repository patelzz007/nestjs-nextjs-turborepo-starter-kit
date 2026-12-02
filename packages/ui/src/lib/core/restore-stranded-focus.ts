/**
 * Focuses `node` when focus is stranded on the page itself (the document's body), as a closing popup can leave it
 * after a pointer pick. Focus held anywhere else stays put, and a node that is gone (`null`) does nothing.
 */
export function restoreStrandedFocus(node: HTMLElement | null): void {
	if (node !== null && node.ownerDocument.activeElement === node.ownerDocument.body) {
		node.focus();
	}
}
