// The signature pad's two contexts: the public API and the parts' configuration (plan F-09: split from
// components/signature-pad.tsx).
//
// **Design:** Interface Segregation — consumers read `SignaturePadApi` (`useSignaturePad`); only the pad's own parts
// read `SignaturePadConfig`. Both are contracts the parts depend on instead of the root (Dependency Inversion).

import * as React from "react";

import type {
	SignaturePadExportOptions,
	SignaturePadFormat,
	SignaturePadLabels,
	SignaturePadPointerType,
	SignaturePadSizing,
	SignaturePadStroke,
} from "./signature-pad-types";

export interface SignaturePadApi {
	readonly strokes: SignaturePadStroke[];
	readonly isEmpty: boolean;
	readonly isDrawing: boolean;
	readonly canUndo: boolean;
	readonly canRedo: boolean;
	readonly disabled: boolean;
	readonly readOnly: boolean;
	readonly clear: () => void;
	readonly undo: () => void;
	readonly redo: () => void;
	/** Moves focus to the first enabled control of the pad (the area itself is not a tab stop). */
	readonly focus: () => void;
	/** With `crop: false` and no size, these four frame the whole area as rendered. */
	readonly toSVG: (options?: SignaturePadExportOptions) => string;
	readonly toDataURL: (options?: SignaturePadExportOptions) => string;
	readonly toBlob: (options?: SignaturePadExportOptions) => Promise<Blob | null>;
	readonly serialize: (format?: SignaturePadFormat, options?: SignaturePadExportOptions) => string;
}

/** What the pad's own parts read: settings, depths and the root's internal actions. */
export interface SignaturePadConfig {
	readonly color: string | undefined;
	readonly minWidth: number;
	readonly maxWidth: number;
	readonly smoothing: number;
	readonly sizing: SignaturePadSizing;
	readonly pointerTypes: readonly SignaturePadPointerType[] | undefined;
	readonly name: string | undefined;
	readonly form: string | undefined;
	readonly required: boolean;
	readonly format: SignaturePadFormat;
	readonly interactive: boolean;
	readonly undoDepth: number;
	readonly redoDepth: number;
	readonly labels: SignaturePadLabels;
	readonly setArea: (node: HTMLDivElement | null) => void;
	readonly setDrawing: (drawing: boolean) => void;
	readonly commitStroke: (stroke: SignaturePadStroke) => void;
	readonly resetToDefault: () => void;
	readonly onStrokeStart: ((details: { readonly pointerType: SignaturePadPointerType }) => void) | undefined;
}

export const SignaturePadContext = React.createContext<SignaturePadApi | null>(null);
export const SignaturePadConfigContext = React.createContext<SignaturePadConfig | null>(null);

/**
 * The nearest pad's state and actions. Throws outside a `SignaturePad`.
 *
 * **How to use:** `const { isEmpty, clear } = useSignaturePad();`
 * **Where to use:** custom controls rendered inside a `SignaturePad`.
 */
export function useSignaturePad(): SignaturePadApi {
	const context = React.useContext(SignaturePadContext);
	if (context === null) {
		throw new Error("useSignaturePad must be used within a SignaturePad");
	}
	return context;
}

/** The pad's configuration, or an error naming the part used outside a `SignaturePad`. */
export function useSignaturePadConfig(part: string): SignaturePadConfig {
	const context = React.useContext(SignaturePadConfigContext);
	if (context === null) {
		throw new Error(`${part} must be used within a SignaturePad`);
	}
	return context;
}
