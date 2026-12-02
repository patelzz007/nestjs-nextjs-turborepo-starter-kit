// Where a pick lands in a text field. Shared by the emoji-picker examples that
// insert into an input: a blurred input keeps its selection, so the pick
// replaces it and the caret lands after it.

/** A field's selection as offsets. */
export interface FieldSelection {
	readonly start: number;
	readonly end: number;
}

/**
 * The selection of `field`. An input type the browser does not select in
 * reports no selection; that reads as a caret at the end of the value.
 */
export function fieldSelection(field: HTMLInputElement): FieldSelection {
	const start = field.selectionStart ?? field.value.length;
	return { start, end: field.selectionEnd ?? start };
}
