// ============================================
// generator/indexed.ts — checked reads of the encoders' tables and buffers
// ============================================
// The PNG / DEFLATE / raster code reads its tables and byte buffers by computed index. Every index is in range by
// construction; reading past the end is a bug in that arithmetic, so it fails loudly here instead of being read
// as 0 (which would silently corrupt the image).

/** An index outside the table or buffer it read. */
export class IndexOutOfRangeError extends RangeError {
	public constructor(index: number, length: number) {
		super(`index ${String(index)} is outside 0..${String(length - 1)}`);
		this.name = "IndexOutOfRangeError";
	}
}

/** The element at `index` of `values`; throws {@link IndexOutOfRangeError} when there is none. */
export function valueAt<T>(values: ArrayLike<T>, index: number): T {
	const value = values[index];
	if (value === undefined) {
		throw new IndexOutOfRangeError(index, values.length);
	}
	return value;
}
