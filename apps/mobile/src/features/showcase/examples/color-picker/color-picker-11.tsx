import { ColorPickerSwatch } from "@workspace/ui-native/components/color-picker";
import { Field } from "@workspace/ui-native/components/field";
import { Slider } from "@workspace/ui-native/components/slider";
import * as React from "react";
import { Text, View } from "react-native";
import { formatColor, toHex, type Rgba } from "@workspace/ui-native/lib/color";

const CHANNEL_MAX = 255;
/** #3b82f6. */
const BLUE: Rgba = { r: 59, g: 130, b: 246, a: 1 };

interface Channel {
	readonly key: "r" | "g" | "b";
	readonly label: string;
}

const CHANNELS: readonly Channel[] = [
	{ key: "r", label: "Red" },
	{ key: "g", label: "Green" },
	{ key: "b", label: "Blue" },
];

export function ColorPicker11Example(): React.JSX.Element {
	const [color, setColor] = React.useState<Rgba>(BLUE);
	const setChannel = React.useCallback(
		(key: "r" | "g" | "b") =>
			(value: number): void => {
				setColor((current: Rgba): Rgba => ({ ...current, [key]: value }));
			},
		[],
	);
	return (
		<View className="gap-3">
			<View className="flex-row items-center gap-3">
				<ColorPickerSwatch color={toHex(color)} shape="round" size="lg" />
				<Text selectable className="text-body font-code text-foreground">
					{formatColor(color, "rgb")}
				</Text>
			</View>
			{CHANNELS.map(({ key, label }: Channel): React.JSX.Element => (
				<Field key={key} label={label}>
					<Slider value={color[key]} onChange={setChannel(key)} min={0} max={CHANNEL_MAX} accessibilityLabel={label} />
				</Field>
			))}
		</View>
	);
}
