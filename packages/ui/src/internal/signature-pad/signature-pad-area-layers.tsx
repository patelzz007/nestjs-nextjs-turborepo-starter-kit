"use client";

// The drawing area's inner layers: the ink (committed strokes and the live path) and the hidden form field (plan
// F-09: split from the 313-line `SignaturePadArea`).
//
// **Design:** presentational components with no state of their own (Single Responsibility); the area owns the refs
// and passes them in.

import * as React from "react";

import { getSignaturePadStrokePath, keyStrokes, type KeyedStroke } from "./signature-pad-geometry";
import type { SignaturePadStroke } from "./signature-pad-types";

interface StrokePathProps {
	readonly stroke: SignaturePadStroke;
}

const StrokePath = React.memo(function StrokePath({ stroke }: StrokePathProps): React.JSX.Element {
	return <path data-slot="signature-pad-stroke" d={getSignaturePadStrokePath(stroke)} fill={stroke.color ?? "currentColor"} />;
});

export interface AreaInkProps {
	readonly strokes: SignaturePadStroke[];
	/** The pad's ink colour; unset, the ink follows `currentColor`. */
	readonly color: string | undefined;
	/** The live stroke's path, painted imperatively while drawing. */
	readonly pathRef: React.Ref<SVGPathElement>;
}

/** Every committed stroke, plus the live stroke's path on top. Invisible to assistive tech: the area speaks its status. */
export function AreaInk({ strokes, color, pathRef }: AreaInkProps): React.JSX.Element {
	const keyedStrokes = React.useMemo((): KeyedStroke[] => keyStrokes(strokes), [strokes]);
	return (
		<svg data-slot="signature-pad-canvas" aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible">
			{keyedStrokes.map(({ key, stroke }): React.JSX.Element => (
				<StrokePath key={key} stroke={stroke} />
			))}
			<path ref={pathRef} fill={color ?? "currentColor"} />
		</svg>
	);
}

export interface AreaFieldProps {
	readonly inputRef: React.Ref<HTMLInputElement>;
	readonly name: string;
	readonly form: string | undefined;
	readonly required: boolean;
	readonly disabled: boolean;
	readonly onFocus: () => void;
}

/** The hidden form field the signature submits through; its value is written by the area, never typed. */
export function AreaField({ inputRef, name, form, required, disabled, onFocus }: AreaFieldProps): React.JSX.Element {
	return (
		<input
			ref={inputRef}
			type="text"
			name={name}
			form={form}
			required={required}
			disabled={disabled}
			defaultValue=""
			tabIndex={-1}
			aria-hidden="true"
			onFocus={onFocus}
			className="pointer-events-none absolute bottom-0 left-1/2 size-px opacity-0"
		/>
	);
}
