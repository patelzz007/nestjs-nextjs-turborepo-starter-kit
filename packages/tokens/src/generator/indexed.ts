// ============================================
// generator/indexed.ts — checked reads of the encoders' tables and buffers
// ============================================
// The PNG / DEFLATE / raster code reads its tables and byte buffers by computed index. Every index is in range by
// construction; reading past the end is a bug in that arithmetic, so it fails loudly here instead of being read
// as 0 (which would silently corrupt the image).

/**
 * An index outside the table or buffer it read.
 *
 * **How to use:** thrown by {@link valueAt}; it means the caller's index arithmetic is wrong.
 * **Where to use:** the encoders.
 * **Design:** a named `RangeError`, so a corrupt image is never produced silently.
 */
export class IndexOutOfRangeError extends RangeError {
	/**
	 * @param index the index read
	 * @param length the length of what it read
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message states the valid range.
	 */
	public constructor(index: number, length: number) {
		super(`index ${String(index)} is outside 0..${String(length - 1)}`);
		this.name = "IndexOutOfRangeError";
	}
}

/**
 * The element at `index` of `values`; throws {@link IndexOutOfRangeError} when there is none.
 *
 * **How to use:** `valueAt(LENGTH_BASES, lengthIndex)`.
 * **Where to use:** every computed-index read in the PNG / DEFLATE / raster code.
 * **Design:** a checked accessor (fail fast instead of reading `undefined` as 0).
 */
export function valueAt<T>(values: ArrayLike<T>, index: number): T {
	const value = values[index];
	if (value === undefined) {
		throw new IndexOutOfRangeError(index, values.length);
	}
	return value;
}
