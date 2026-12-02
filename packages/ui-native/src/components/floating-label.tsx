// A text field's floating label (the web kit's `FloatingLabelFrame`): it rests inside the empty box at the
// size of the text the field will hold, and rises onto the top border, a quarter smaller, once the field has
// focus or a value. Raised, it sits on the border over a patch of the field's own fill, which hides the line
// behind it (an outlined field takes the fill of the surface under it, lib/field-surface.ts).
//
// Where the label rests is left to layout (centred on a single line, on the first line of several); its
// measured place is what the rise starts from, so the label never needs the box's height or padding as
// numbers. It is drawn, never focused or read: the control inside the field carries the field's name.

import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { type LayoutChangeEvent, View, type ViewInstance } from "react-native";
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { withUniwind } from "uniwind";

import { cn } from "../lib/cn";
import { FLOATING_LABEL_TIMING } from "../lib/motion";

const StyledAnimatedText = withUniwind(Animated.Text);

/** A raised label's size against a resting one. */
export const FLOATING_LABEL_RAISED_SCALE = 0.75;

/** Progress of the rise: resting in the box, raised onto the border. */
const RESTING = 0;
const RAISED = 1;

/** The box the resting label is laid out in: inset as the field's text is, so the two line up. */
export const floatingLabelSlotVariants = cva("pointer-events-none absolute top-0", {
	variants: {
		/** The field's size: the inset matches the box's padding, less the label's own `px-1`. */
		size: {
			sm: "inset-x-2",
			md: "inset-x-2.5",
			lg: "inset-x-3",
		},
		/** A single line centres the resting label; several rest it on the first line. */
		multiline: {
			true: "",
			false: "bottom-0 justify-center",
		},
	},
	compoundVariants: [
		// The first line's top, as the field's text has it (inputTextVariants).
		{ multiline: true, size: "sm", className: "pt-2" },
		{ multiline: true, size: "md", className: "pt-3" },
		{ multiline: true, size: "lg", className: "pt-3.5" },
	],
	defaultVariants: { size: "md", multiline: false },
});

/** The label itself, at the field's text size; `tone` follows the field's focus and state. */
export const floatingLabelTextVariants = cva("self-start px-1 font-sans", {
	variants: {
		size: {
			sm: "text-body",
			md: "text-body-lg",
			lg: "text-h3",
		},
		tone: {
			default: "text-muted-foreground",
			focused: "text-ring",
			error: "text-destructive-foreground",
		},
	},
	defaultVariants: { size: "md", tone: "default" },
});

type FloatingLabelVariantProps = VariantProps<typeof floatingLabelTextVariants>;
export type FloatingLabelSize = NonNullable<FloatingLabelVariantProps["size"]>;
export type FloatingLabelTone = NonNullable<FloatingLabelVariantProps["tone"]>;

interface RestingPlace {
	/** The resting label's top, in the slot. */
	readonly top: number;
	readonly height: number;
}

export interface FloatingLabelProps {
	/** The field's visible name. */
	readonly label: string;
	/** On the border (the field has focus, a value or a leading addon), or resting in the empty box. */
	readonly raised: boolean;
	readonly size?: FloatingLabelSize | undefined;
	readonly multiline?: boolean | undefined;
	readonly tone?: FloatingLabelTone | undefined;
	/**
	 * The fill behind the label, which hides the border under the raised label: the outlined field's own fill
	 * (`FIELD_SURFACE_FILL`). A field with no border to hide (ghost, underline) or a fill of its own (filled)
	 * leaves it out.
	 */
	readonly fillClassName?: string | undefined;
	/** The field label's id, which the control is labelled by (Android's `accessibilityLabelledBy`). */
	readonly nativeID?: string | undefined;
	readonly testID?: string | undefined;
}

export const FloatingLabel = React.memo(
	React.forwardRef<ViewInstance, FloatingLabelProps>(function FloatingLabel(
		{ label, raised, size = "md", multiline = false, tone = "default", fillClassName, nativeID, testID }: FloatingLabelProps,
		ref: React.ForwardedRef<ViewInstance>,
	): React.JSX.Element {
		const [restingPlace, setRestingPlace] = React.useState<RestingPlace | null>(null);
		const progress = useSharedValue(raised ? RAISED : RESTING);

		React.useEffect((): void => {
			progress.value = withTiming(raised ? RAISED : RESTING, FLOATING_LABEL_TIMING);
		}, [progress, raised]);

		const handleLayout = React.useCallback((event: LayoutChangeEvent): void => {
			const { y, height } = event.nativeEvent.layout;
			setRestingPlace((current: RestingPlace | null): RestingPlace | null => (current?.top === y && current.height === height ? current : { top: y, height }));
		}, []);

		// Raised, the label's middle sits on the slot's top edge, which is the border.
		const raisedOffset = restingPlace === null ? 0 : -(restingPlace.top + (restingPlace.height * FLOATING_LABEL_RAISED_SCALE) / 2);
		const animatedStyle = useAnimatedStyle(() => ({
			transform: [
				{ translateY: interpolate(progress.value, [RESTING, RAISED], [0, raisedOffset]) },
				{ scale: interpolate(progress.value, [RESTING, RAISED], [1, FLOATING_LABEL_RAISED_SCALE]) },
			],
		}));
		const style = React.useMemo(() => [{ transformOrigin: "left top" }, animatedStyle], [animatedStyle]);

		return (
			<View ref={ref} pointerEvents="none" className={floatingLabelSlotVariants({ size, multiline })}>
				<StyledAnimatedText
					nativeID={nativeID}
					testID={testID}
					accessible={false}
					importantForAccessibility="no"
					numberOfLines={1}
					onLayout={handleLayout}
					style={style}
					// Hidden until its resting place is measured, so a field that opens with a value never shows the label in the wrong place.
					className={cn(floatingLabelTextVariants({ size, tone }), fillClassName, restingPlace === null ? "opacity-0" : undefined)}>
					{label}
				</StyledAnimatedText>
			</View>
		);
	}),
);
