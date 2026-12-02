"use client";

import * as React from "react";
import { useState } from "react";
import { Badge } from "@workspace/ui/components/badge";
import {
	ColorPicker,
	type ColorPickerChannel,
	ColorPickerChannelInput,
	ColorPickerCopy,
	ColorPickerSlider,
	formatColor,
	getForegroundColor,
	isColorInSrgb,
	parseColor,
} from "@workspace/ui/components/color-picker";

import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@workspace/ui/components/card";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@workspace/ui/components/input-group";
import { Label } from "@workspace/ui/components/label";

/** The theme tokens the preview re-points, as custom properties on its own style, typed so it needs no cast. */
export type PrimaryTokens = React.CSSProperties & Record<`--${string}`, string>;

/** Both tokens once a colour is picked, with a readable ink on it; none (the page's own theme) while it is empty. */
export function primaryTokensFor(primary: string | null): PrimaryTokens {
	const color = parseColor(primary);
	return color === null ? {} : { "--primary": formatColor(color, "oklch"), "--primary-foreground": getForegroundColor(color) };
}

/** The declaration the copy field shows. */
export function primaryCssLine(primary: string | null): string {
	return `--primary: ${primary ?? "none"};`;
}

interface ChannelRow {
	readonly channel: ColorPickerChannel;
	readonly short: string;
}

const CHANNELS: readonly ChannelRow[] = [
	{ channel: "lightness", short: "L" },
	{ channel: "chroma", short: "C" },
	{ channel: "hue", short: "H" },
];

export function ColorPicker6Example(): React.JSX.Element {
	/* Tailwind's blue-500, a P3 color: its chroma runs past sRGB. */
	const [primary, setPrimary] = useState<string | null>("oklch(62.3% 0.214 259.815)");
	const color = parseColor(primary);
	/* The preview re-points the theme tokens themselves, so the Button and the
     Badge below render exactly as they would with this --primary. */
	const previewStyle = primaryTokensFor(primary);

	return (
		<Card className="w-full max-w-md">
			<CardHeader>
				<CardTitle>Primary color</CardTitle>
				<CardDescription>Tune the --primary token in OKLCH, the format shadcn and Tailwind v4 themes use.</CardDescription>
			</CardHeader>
			<CardContent>
				<div className="flex flex-col gap-5">
					<ColorPicker value={primary} onValueChange={setPrimary} format="oklch" aria-label="Primary color">
						<div className="grid gap-3">
							{CHANNELS.map(({ channel, short }: ChannelRow): React.JSX.Element => (
								<div key={channel} className="grid grid-cols-[1rem_1fr_4.5rem] items-center gap-3">
									<span aria-hidden="true" className="text-xs font-medium text-muted-foreground">
										{short}
									</span>
									<ColorPickerSlider channel={channel} colorSpace="oklch" />
									<InputGroup>
										<ColorPickerChannelInput channel={channel} colorSpace="oklch" />
									</InputGroup>
								</div>
							))}
						</div>
						<InputGroup>
							<InputGroupInput readOnly value={primaryCssLine(primary)} aria-label="CSS variable" />
							<InputGroupAddon align="inline-end">
								<ColorPickerCopy size="icon-xs" />
							</InputGroupAddon>
						</InputGroup>
					</ColorPicker>
					<div className="flex flex-wrap items-center gap-3" style={previewStyle}>
						{/* Each fills with --primary and draws on --primary-foreground,
                so all three follow the picked color. */}
						<Button>Save changes</Button>
						<Badge>New</Badge>
						<div className="flex items-center gap-2">
							<Checkbox id="primary-notify" defaultChecked />
							<Label htmlFor="primary-notify">Notify team</Label>
						</div>
						{color && !isColorInSrgb(color) ? (
							<Badge variant="warning-light" className="ms-auto">
								Outside sRGB
							</Badge>
						) : null}
					</div>
				</div>
			</CardContent>
		</Card>
	);
}
