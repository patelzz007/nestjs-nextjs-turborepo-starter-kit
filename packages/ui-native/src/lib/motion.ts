// The app's motion: named springs for Reanimated (ADR 036). Components never
// hand-type spring physics; they pick one of these, so the app moves as one.
// Every spring follows the OS "Reduce Motion" setting: with it on, the value
// jumps to its target instead of animating.

import { MOTION } from "@workspace/tokens";
import { Easing, ReduceMotion, type EasingFunction, type WithSpringConfig, type WithTimingConfig } from "react-native-reanimated";

/**
 * Selection changes that move layout (the tab bar's expanding tab). Critically
 * damped and clamped: it eases into place without overshooting. Overshoot
 * would make a growing tab briefly too wide and a shrinking one too narrow,
 * and every neighbour would wobble left and right before settling.
 */
export const SELECTION_SPRING: WithSpringConfig = {
	/** Perceived duration in ms (Reanimated settles the tail over ~1.5×). */
	duration: 380,
	dampingRatio: 1,
	overshootClamping: true,
	reduceMotion: ReduceMotion.System,
};

/**
 * Panels that slide in from an edge (the app drawer). Critically damped and
 * clamped like SELECTION_SPRING, so a panel never bounces past the edge.
 */
export const PANEL_SPRING: WithSpringConfig = {
	/** Perceived duration in ms (Reanimated settles the tail over ~1.5×). */
	duration: 340,
	dampingRatio: 1,
	overshootClamping: true,
	reduceMotion: ReduceMotion.System,
};

export interface PulseMotion {
	/** One full fade out and back, in ms. */
	readonly cycleMs: number;
	/** The faintest the element gets, half-way through the cycle. */
	readonly minOpacity: number;
	readonly easing: EasingFunction;
}

/**
 * A slow breathing fade for a "live" indicator (the auth panel's status dot):
 * exactly Tailwind's `animate-pulse`, which the web panel uses — a 2 s cycle,
 * fading to half opacity at its middle, on cubic-bezier(0.4, 0, 0.6, 1).
 */
export const PULSE: PulseMotion = {
	cycleMs: 2000,
	minOpacity: 0.5,
	easing: Easing.bezierFn(0.4, 0, 0.6, 1),
};

/**
 * A selection mark appearing or going (a checkbox's tick, a radio's dot): a quick pop, so a tap
 * reads as answered at once. Arriving springs out from the centre; going is a shorter shrink.
 */
export const TOGGLE_MARK_MS = { enter: 160, exit: 110 };

/** One header control swapping for another (the menu button for a back button): a short, plain fade, in ms. */
export const CONTROL_SWAP_MS = 180;

/**
 * A floating label rising onto a field's border, or settling back into the empty box (FloatingLabel): quick,
 * as the web field's `transition` (150 ms), so it answers the tap at once. Reduce Motion moves it in place.
 */
export const FLOATING_LABEL_TIMING: WithTimingConfig = { duration: 150, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.System };

const { "ease-emphasized-enter": EMPHASIZED_ENTER, "ease-overlay-emphasized": OVERLAY_EMPHASIZED } = MOTION;

/** The tokens' `ease-overlay-emphasized` (the web toast's curve: a fast start that glides to rest), as a Reanimated easing. */
export const OVERLAY_EMPHASIZED_EASING: EasingFunction = Easing.bezierFn(OVERLAY_EMPHASIZED.x1, OVERLAY_EMPHASIZED.y1, OVERLAY_EMPHASIZED.x2, OVERLAY_EMPHASIZED.y2);

/**
 * A toast arriving and leaving (the web toast's 500 ms slide on the same curve).
 * Leaving is quicker than arriving: the person already read it, or sent it away.
 */
export const TOAST_MOTION = {
	enter: { duration: 500, easing: OVERLAY_EMPHASIZED_EASING, reduceMotion: ReduceMotion.System } satisfies WithTimingConfig,
	exit: { duration: 300, easing: OVERLAY_EMPHASIZED_EASING, reduceMotion: ReduceMotion.System } satisfies WithTimingConfig,
	/** A swipe that falls short springs back to place without overshooting. */
	settle: { duration: 300, dampingRatio: 1, overshootClamping: true, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
};

/** The tokens' `ease-emphasized-enter` (decelerating: quick start, long settle), as a Reanimated easing. */
export const EMPHASIZED_ENTER_EASING: EasingFunction = Easing.bezierFn(EMPHASIZED_ENTER.x1, EMPHASIZED_ENTER.y1, EMPHASIZED_ENTER.x2, EMPHASIZED_ENTER.y2);

/** How long a page change takes — the tab cross-fade and the header title that moves with it. Long enough to read as motion, short enough never to wait on it. */
export const PAGE_CHANGE_MS = 260;

/** The header title moving with a page change: the tab transition's duration and curve. */
export const PAGE_TITLE_TIMING: WithTimingConfig = {
	duration: PAGE_CHANGE_MS,
	easing: EMPHASIZED_ENTER_EASING,
	reduceMotion: ReduceMotion.System,
};

/** The launch screen's opening moment (LaunchScreen): the mark settles and lifts, the words rise under it. */
export const LAUNCH_MOTION = {
	/** The faces part, then spring back together. */
	partMs: 260,
	settleSpring: { duration: 520, dampingRatio: 0.82, reduceMotion: ReduceMotion.System } satisfies WithSpringConfig,
	/** The mark lifts to make room for the words. */
	liftDelayMs: 140,
	liftMs: 640,
	/** The words fade up under the mark. */
	wordsDelayMs: 320,
	wordsMs: 560,
	/** Light travels once around the cube in this long, for as long as the app is starting. */
	lightCycleMs: 2400,
	lightDelayMs: 900,
} satisfies Readonly<Record<string, number | WithSpringConfig>>;

/**
 * A sheet rising from the bottom edge and its backdrop fading with it (BottomSheet, the date range
 * picker): the scanner's curves, a little quicker, since a sheet covers less of the screen.
 */
export const SHEET_MOTION = {
	enter: { duration: 320, easing: EMPHASIZED_ENTER_EASING, reduceMotion: ReduceMotion.System } satisfies WithTimingConfig,
	exit: { duration: 220, easing: Easing.in(Easing.cubic), reduceMotion: ReduceMotion.System } satisfies WithTimingConfig,
};

/**
 * The full-screen QR scanner (QrScanner) arriving and leaving: the live camera and everything over it
 * slide as ONE sheet, so the picture and its controls never part. Leaving is quicker and accelerates
 * away — the person is done with it. Reduce Motion shows and hides it in place.
 */
export const SCANNER_SHEET_MOTION = {
	enter: { duration: 380, easing: EMPHASIZED_ENTER_EASING, reduceMotion: ReduceMotion.System } satisfies WithTimingConfig,
	exit: { duration: 260, easing: Easing.in(Easing.cubic), reduceMotion: ReduceMotion.System } satisfies WithTimingConfig,
};

/**
 * The scan line sweeping the QR scanner's window while it looks for a code: down, then back up, at an
 * even pace that eases only at the edges. One sweep per direction.
 */
export const SCAN_LINE_MOTION = { duration: 1800, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System } satisfies WithTimingConfig;
