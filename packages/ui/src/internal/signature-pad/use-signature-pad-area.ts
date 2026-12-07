// The drawing area's behaviour as hooks (plan F-09: split from the 313-line `SignaturePadArea`): the latest props
// in a ref, the hidden form field, live ink painting, pointer handling and the undo / redo shortcuts.
//
// **Design:** Single Responsibility per hook; every handler is stable and reads the latest render through one ref,
// so the area's element gets stable props. The ink rules are pure functions in `signature-pad-ink.ts`.

import * as React from "react";

import type { SignaturePadApi, SignaturePadConfig } from "./signature-pad-context";
import { serializeSignaturePad } from "./signature-pad-export";
import { getSignaturePadStrokePath } from "./signature-pad-geometry";
import { acceptsPress, addSample, beginLiveStroke, finishedStroke, readCoalescedSamples, shortcutLetterOf, toPointerType, type LiveStroke } from "./signature-pad-ink";
import type { SignaturePadStroke } from "./signature-pad-types";

type PointerHandler = React.PointerEventHandler<HTMLDivElement> | undefined;

/** The consumer's own handlers, called before the area's. */
export interface AreaHandlers {
	readonly onPointerDown: PointerHandler;
	readonly onPointerMove: PointerHandler;
	readonly onPointerUp: PointerHandler;
	readonly onPointerCancel: PointerHandler;
	readonly onLostPointerCapture: PointerHandler;
	readonly onKeyDown: React.KeyboardEventHandler<HTMLDivElement> | undefined;
}

/** This render's API, config and consumer handlers. */
export interface AreaLatest extends AreaHandlers {
	readonly api: SignaturePadApi;
	readonly config: SignaturePadConfig;
}

/** The latest render's API, config and handlers in a ref, for stable handlers. */
export function useAreaLatest(latest: AreaLatest): React.RefObject<AreaLatest> {
	const latestRef = React.useRef<AreaLatest>(latest);
	React.useLayoutEffect((): void => {
		latestRef.current = latest;
	});
	return latestRef;
}

/** The hidden form field's ref and its focus hand-off. */
export interface AreaFormField {
	readonly inputRef: React.RefObject<HTMLInputElement | null>;
	readonly handleInputFocus: () => void;
}

/**
 * The hidden form field: its value kept in step with the strokes, and the pad restored on a form reset. The value is
 * set imperatively: a PNG needs a canvas, which only exists in the browser, and a controlled `value` would then differ
 * between server and client. The reset listens on the input's own root (the document, or a shadow root) and asks for
 * its form at reset time, so a `form` attribute or an owner that changes later is still honoured; the restore waits a
 * task, like a native reset's default action, because any listener may still cancel it.
 */
export function useAreaFormField(latestRef: React.RefObject<AreaLatest>, strokes: SignaturePadStroke[], config: SignaturePadConfig): AreaFormField {
	const inputRef = React.useRef<HTMLInputElement>(null);
	const { format, name } = config;
	React.useEffect((): void => {
		if (inputRef.current !== null) {
			inputRef.current.value = serializeSignaturePad(strokes, format);
		}
	}, [strokes, format, name]);
	React.useEffect((): (() => void) | undefined => {
		const root = inputRef.current?.getRootNode();
		if (root === undefined) {
			return undefined;
		}
		let pending = 0;
		const onReset = (event: Event): void => {
			if (event.target !== inputRef.current?.form) {
				return;
			}
			pending = window.setTimeout((): void => {
				if (!event.defaultPrevented) {
					latestRef.current.config.resetToDefault();
				}
			});
		};
		root.addEventListener("reset", onReset, true);
		return (): void => {
			root.removeEventListener("reset", onReset, true);
			window.clearTimeout(pending);
		};
	}, [name, latestRef]);
	/* A failed `required` check focuses the hidden input; hand that to the pad. */
	const handleInputFocus = React.useCallback((): void => {
		latestRef.current.api.focus();
	}, [latestRef]);
	return { inputRef, handleInputFocus };
}

/** The live stroke, its painted path, and the frame-batched painter. */
interface LivePainter {
	readonly liveRef: React.RefObject<LiveStroke | null>;
	readonly pathRef: React.RefObject<SVGPathElement | null>;
	readonly schedulePaint: () => void;
	/** Ends the live stroke: clears the painted path in the same event the stroke commits, so the ink never blinks. */
	readonly endPaint: () => void;
}

/** Paints the live stroke at most once a frame, straight to its path: it changes every pointer move and nothing renders from it. */
function useLivePainter(): LivePainter {
	const liveRef = React.useRef<LiveStroke | null>(null);
	const pathRef = React.useRef<SVGPathElement>(null);
	const frameRef = React.useRef(0);
	React.useEffect((): (() => void) => {
		return (): void => {
			cancelAnimationFrame(frameRef.current);
		};
	}, []);
	const paint = React.useCallback((): void => {
		frameRef.current = 0;
		const live = liveRef.current;
		pathRef.current?.setAttribute("d", live === null ? "" : getSignaturePadStrokePath({ points: live.points }));
	}, []);
	const schedulePaint = React.useCallback((): void => {
		if (frameRef.current === 0) {
			frameRef.current = requestAnimationFrame(paint);
		}
	}, [paint]);
	const endPaint = React.useCallback((): void => {
		liveRef.current = null;
		cancelAnimationFrame(frameRef.current);
		frameRef.current = 0;
		pathRef.current?.setAttribute("d", "");
	}, []);
	return { liveRef, pathRef, schedulePaint, endPaint };
}

/** The area's stable pointer handlers, and the live path they paint. */
export interface AreaPointer {
	readonly pathRef: React.RefObject<SVGPathElement | null>;
	readonly handlePointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
	readonly handlePointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
	readonly handlePointerUp: (event: React.PointerEvent<HTMLDivElement>) => void;
	readonly handlePointerCancel: (event: React.PointerEvent<HTMLDivElement>) => void;
	readonly handleLostPointerCapture: (event: React.PointerEvent<HTMLDivElement>) => void;
}

/** Starts a stroke on a press: a pen landing mid-stroke replaces a touch stroke (a resting palm); any other second press is ignored. */
function startStroke(event: React.PointerEvent<HTMLDivElement>, config: SignaturePadConfig, painter: Pick<LivePainter, "liveRef" | "schedulePaint">): void {
	const area = event.currentTarget;
	const pointerType = toPointerType(event.pointerType);
	if (!acceptsPress(event, config, pointerType)) {
		return;
	}
	const current = painter.liveRef.current;
	if (current !== null && (current.pointerType !== "touch" || pointerType !== "pen")) {
		return;
	}
	/* No preventDefault: the native mousedown focuses the area without
	   `:focus-visible`. Touch scrolling and text selection are already off
	   through `touch-none` and `select-none`. */
	try {
		area.setPointerCapture(event.pointerId);
	} catch {
		/* Only a pointer that is no longer active refuses capture. */
	}
	const next = beginLiveStroke(event, area, pointerType);
	painter.liveRef.current = next;
	addSample(next, config, event.clientX, event.clientY, event.pressure, event.timeStamp);
	painter.schedulePaint();
	config.setDrawing(true);
	config.onStrokeStart?.({ pointerType });
}

/** Pointer down / move / up / cancel / lost capture, each calling the consumer's handler first. */
export function useAreaPointer(latestRef: React.RefObject<AreaLatest>): AreaPointer {
	const painter = useLivePainter();
	const { liveRef, schedulePaint, endPaint } = painter;
	/** `commit: false` discards: a pointercancel is the platform taking the pointer back, often a rejected palm. */
	const finish = React.useCallback(
		(pointerId: number, commit: boolean): void => {
			const live = liveRef.current;
			if (live?.pointerId !== pointerId) {
				return;
			}
			const { config } = latestRef.current;
			endPaint();
			config.setDrawing(false);
			if (commit) {
				config.commitStroke(finishedStroke(live, config.color));
			}
		},
		[liveRef, latestRef, endPaint],
	);
	const handlePointerDown = React.useCallback(
		(event: React.PointerEvent<HTMLDivElement>): void => {
			latestRef.current.onPointerDown?.(event);
			startStroke(event, latestRef.current.config, { liveRef, schedulePaint });
		},
		[latestRef, liveRef, schedulePaint],
	);
	const handlePointerMove = React.useCallback(
		(event: React.PointerEvent<HTMLDivElement>): void => {
			const { config, onPointerMove } = latestRef.current;
			onPointerMove?.(event);
			const live = liveRef.current;
			if (live?.pointerId !== event.pointerId) {
				return;
			}
			for (const sample of readCoalescedSamples(event.nativeEvent)) {
				addSample(live, config, sample.clientX, sample.clientY, sample.pressure, sample.timeStamp);
			}
			schedulePaint();
		},
		[latestRef, liveRef, schedulePaint],
	);
	const handlePointerUp = React.useCallback(
		(event: React.PointerEvent<HTMLDivElement>): void => {
			latestRef.current.onPointerUp?.(event);
			finish(event.pointerId, true);
		},
		[latestRef, finish],
	);
	const handlePointerCancel = React.useCallback(
		(event: React.PointerEvent<HTMLDivElement>): void => {
			latestRef.current.onPointerCancel?.(event);
			finish(event.pointerId, false);
		},
		[latestRef, finish],
	);
	const handleLostPointerCapture = React.useCallback(
		(event: React.PointerEvent<HTMLDivElement>): void => {
			latestRef.current.onLostPointerCapture?.(event);
			finish(event.pointerId, true);
		},
		[latestRef, finish],
	);
	return { pathRef: painter.pathRef, handlePointerDown, handlePointerMove, handlePointerUp, handlePointerCancel, handleLostPointerCapture };
}

/**
 * ⌘Z undoes, ⌘⇧Z / ⌘Y redo, on the area or on any control pinned in it. Pressed on a pinned control, the action may
 * disable that control (Undo at the start of history), and focus would fall to `<body>`; it moves to the area instead.
 */
export function useAreaShortcuts(latestRef: React.RefObject<AreaLatest>): (event: React.KeyboardEvent<HTMLDivElement>) => void {
	return React.useCallback(
		(event: React.KeyboardEvent<HTMLDivElement>): void => {
			latestRef.current.onKeyDown?.(event);
			const { api, config } = latestRef.current;
			if (event.defaultPrevented || !config.interactive || !(event.metaKey || event.ctrlKey) || event.altKey) {
				return;
			}
			const key = shortcutLetterOf(event);
			const fromControl = event.target !== event.currentTarget;
			const undo = key === "z" && !event.shiftKey && api.canUndo;
			const redo = !undo && (key === "y" || (key === "z" && event.shiftKey)) && api.canRedo;
			if (!undo && !redo) {
				return;
			}
			event.preventDefault();
			if (undo) {
				api.undo();
			} else {
				api.redo();
			}
			if (fromControl) {
				api.focus();
			}
		},
		[latestRef],
	);
}
