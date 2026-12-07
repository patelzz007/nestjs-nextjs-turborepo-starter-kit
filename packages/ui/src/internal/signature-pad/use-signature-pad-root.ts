// The signature pad root's state: strokes with undo history, the API object, and the stable `apiRef` handle (plan
// F-09: split from the 165-line `SignaturePad` component).
//
// **Design:** Single Responsibility per hook — `useSignaturePadState` owns the value and its history,
// `useApiHandle` owns the imperative handle's identity. The structural comparisons are pure functions, testable alone.

import * as React from "react";

import type { SignaturePadApi } from "./signature-pad-context";
import { serializeSignaturePad, signaturePadToBlob, signaturePadToDataURL, signaturePadToSVG, withAreaDefaults } from "./signature-pad-export";
import type { SignaturePadPoint, SignaturePadStroke } from "./signature-pad-types";

/** Undo steps kept. */
const HISTORY_LIMIT = 100;
const NO_STROKES: SignaturePadStroke[] = [];

function samePoint(a: SignaturePadPoint | undefined, b: SignaturePadPoint | undefined): boolean {
	return a?.join() === b?.join();
}

/**
 * Whether two stroke lists hold the same ink. Structural, not identity: form libraries and other stores hand back a
 * deep copy of the value, and identity alone read every copy as an outside change and voided undo. First and last
 * point are enough to tell a copy from a real edit.
 */
export function sameStrokes(a: readonly SignaturePadStroke[], b: readonly SignaturePadStroke[]): boolean {
	if (a === b) {
		return true;
	}
	if (a.length !== b.length) {
		return false;
	}
	// Equal lengths, so each stroke's slice of `b` holds exactly its counterpart.
	return a.every((stroke, index): boolean =>
		b.slice(index, index + 1).every((other): boolean => {
			if (stroke === other) {
				return true;
			}
			const { points } = stroke;
			return (
				stroke.color === other.color && points.length === other.points.length && samePoint(points.at(0), other.points.at(0)) && samePoint(points.at(-1), other.points.at(-1))
			);
		}),
	);
}

/** The undo and redo stacks, and the value they lead to. */
export interface StrokeHistory {
	readonly past: SignaturePadStroke[][];
	readonly future: SignaturePadStroke[][];
	/** The value this history leads to. A value it does not match came from outside, and the history is void. */
	readonly present: SignaturePadStroke[];
}

/** What the `apiRef` handle is rebuilt on: a change to any of these makes a new handle. */
export type HandleKey = readonly [strokes: SignaturePadStroke[], history: StrokeHistory, isDrawing: boolean, disabled: boolean, readOnly: boolean];

function sameHandleKey([strokesA, historyA, drawingA, disabledA, readOnlyA]: HandleKey, [strokesB, historyB, drawingB, disabledB, readOnlyB]: HandleKey): boolean {
	return strokesA === strokesB && historyA === historyB && drawingA === drawingB && disabledA === disabledB && readOnlyA === readOnlyB;
}

/** A handle whose members read the latest render's API, so it can stay one object across renders. */
function createLiveApi(source: React.RefObject<SignaturePadApi>): SignaturePadApi {
	return {
		get strokes(): SignaturePadStroke[] {
			return source.current.strokes;
		},
		get isEmpty(): boolean {
			return source.current.isEmpty;
		},
		get isDrawing(): boolean {
			return source.current.isDrawing;
		},
		get canUndo(): boolean {
			return source.current.canUndo;
		},
		get canRedo(): boolean {
			return source.current.canRedo;
		},
		get disabled(): boolean {
			return source.current.disabled;
		},
		get readOnly(): boolean {
			return source.current.readOnly;
		},
		clear: (): void => {
			source.current.clear();
		},
		undo: (): void => {
			source.current.undo();
		},
		redo: (): void => {
			source.current.redo();
		},
		focus: (): void => {
			source.current.focus();
		},
		toSVG: (options): string => source.current.toSVG(options),
		toDataURL: (options): string => source.current.toDataURL(options),
		toBlob: (options): Promise<Blob | null> => source.current.toBlob(options),
		serialize: (format, options): string => source.current.serialize(format, options),
	};
}

/** What the root's state reads from its props. */
export interface SignaturePadStateOptions {
	readonly value: SignaturePadStroke[] | undefined;
	readonly defaultValue: SignaturePadStroke[] | undefined;
	readonly onValueChange: ((value: SignaturePadStroke[]) => void) | undefined;
	readonly disabled: boolean;
	readonly readOnly: boolean;
}

/** The pad's API, the root-only actions the config carries, and the handle key. */
export interface SignaturePadState {
	readonly api: SignaturePadApi;
	readonly undoDepth: number;
	readonly redoDepth: number;
	/** Registers the drawing area: the node `focus` and the exports read. */
	readonly setArea: (node: HTMLDivElement | null) => void;
	readonly setDrawing: (drawing: boolean) => void;
	/** Appends a finished stroke as one undo step. */
	readonly appendStroke: (stroke: SignaturePadStroke) => void;
	/** Restores the initial strokes, as a native field does on a form reset. */
	readonly resetToDefault: () => void;
	/** What the `apiRef` handle is rebuilt on. */
	readonly handleKey: HandleKey;
}

/**
 * The strokes (controlled or not), their undo / redo history, and the API built over them.
 *
 * **Where to use:** the `SignaturePad` root only.
 */
export function useSignaturePadState(options: SignaturePadStateOptions): SignaturePadState {
	const { value, defaultValue, onValueChange, disabled, readOnly } = options;
	const [uncontrolled, setUncontrolled] = React.useState<SignaturePadStroke[]>(defaultValue ?? NO_STROKES);
	const strokes = value ?? uncontrolled;
	/* What a form reset restores, as a native field returns to its default. */
	const [initialValue] = React.useState<SignaturePadStroke[]>(defaultValue ?? NO_STROKES);
	const [history, setStrokeHistory] = React.useState<StrokeHistory>({ past: [], future: [], present: strokes });
	const [isDrawing, setDrawing] = React.useState(false);
	const areaRef = React.useRef<HTMLDivElement | null>(null);
	const synced = sameStrokes(history.present, strokes);
	const past = synced ? history.past : [];
	const future = synced ? history.future : [];

	const setStrokes = (next: SignaturePadStroke[], nextStrokeHistory: StrokeHistory): void => {
		setStrokeHistory(nextStrokeHistory);
		if (value === undefined) {
			setUncontrolled(next);
		}
		onValueChange?.(next);
	};
	const commit = (next: SignaturePadStroke[]): void => {
		setStrokes(next, { past: [...past, strokes].slice(-HISTORY_LIMIT), future: [], present: next });
	};
	const api: SignaturePadApi = {
		strokes,
		isEmpty: strokes.length === 0,
		isDrawing,
		canUndo: past.length > 0,
		canRedo: future.length > 0,
		disabled,
		readOnly,
		clear: (): void => {
			if (strokes.length > 0) {
				commit([]);
			}
		},
		undo: (): void => {
			const previous = past.at(-1);
			if (previous !== undefined) {
				setStrokes(previous, { past: past.slice(0, -1), future: [strokes, ...future], present: previous });
			}
		},
		redo: (): void => {
			const [next, ...rest] = future;
			if (next !== undefined) {
				setStrokes(next, { past: [...past, strokes], future: rest, present: next });
			}
		},
		focus: (): void => {
			areaRef.current?.focus({ preventScroll: true });
		},
		toSVG: (options): string => signaturePadToSVG(strokes, withAreaDefaults(areaRef.current, options)),
		toDataURL: (options): string => signaturePadToDataURL(strokes, withAreaDefaults(areaRef.current, options)),
		toBlob: (options): Promise<Blob | null> => signaturePadToBlob(strokes, withAreaDefaults(areaRef.current, options)),
		serialize: (serializeFormat, options): string => serializeSignaturePad(strokes, serializeFormat, withAreaDefaults(areaRef.current, options)),
	};

	return {
		api,
		undoDepth: past.length,
		redoDepth: future.length,
		setArea: (node: HTMLDivElement | null): void => {
			areaRef.current = node;
		},
		setDrawing,
		appendStroke: (stroke: SignaturePadStroke): void => {
			commit([...strokes, stroke]);
		},
		resetToDefault: (): void => {
			if (!sameStrokes(strokes, initialValue)) {
				commit(initialValue);
			}
		},
		handleKey: [strokes, history, isDrawing, disabled, readOnly],
	};
}

/**
 * Exposes the API through `apiRef` as one object that is rebuilt only when the pad's state changes. Members read the
 * latest render through getters. A handle rebuilt on every render made a state-setter `apiRef` loop until React
 * threw; a handle that never changed left such a consumer frozen at its mount state.
 *
 * **Where to use:** the `SignaturePad` root only.
 */
export function useApiHandle(apiRef: React.Ref<SignaturePadApi> | undefined, api: SignaturePadApi, handleKey: HandleKey): void {
	const latestApi = React.useRef<SignaturePadApi>(api);
	const handleRef = React.useRef<{ readonly key: HandleKey; readonly handle: SignaturePadApi } | null>(null);
	React.useLayoutEffect((): void => {
		latestApi.current = api;
	});
	const [strokes, history, isDrawing, disabled, readOnly] = handleKey;
	React.useImperativeHandle(apiRef, (): SignaturePadApi => {
		const key: HandleKey = [strokes, history, isDrawing, disabled, readOnly];
		const cached = handleRef.current;
		if (cached !== null && sameHandleKey(cached.key, key)) {
			return cached.handle;
		}
		const handle = createLiveApi(latestApi);
		handleRef.current = { key, handle };
		return handle;
	}, [strokes, history, isDrawing, disabled, readOnly]);
}
