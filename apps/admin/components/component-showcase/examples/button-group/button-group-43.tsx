"use client";

import type * as React from "react";
import { MinusIcon, TrendingDownIcon, TrendingUpIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { Button } from "@workspace/ui/components/button";
import { ButtonGroup } from "@workspace/ui/components/button-group";

interface Stance {
	readonly id: string;
	readonly label: string;
	readonly icon: React.JSX.Element;
}

const stances: readonly Stance[] = [
	{
		id: "buy",
		label: "Buy",
		icon: <TrendingUpIcon aria-hidden="true" />,
	},
	{
		id: "hold",
		label: "Hold",
		icon: <MinusIcon aria-hidden="true" />,
	},
	{
		id: "sell",
		label: "Sell",
		icon: <TrendingDownIcon aria-hidden="true" />,
	},
];

export function ButtonGroup43Example(): React.JSX.Element {
	const [active, setActive] = useState<string | null>(null);

	/** Selects the clicked stance, or clears it when it was already active. */
	const handleToggle = useCallback((id: string): void => {
		setActive((current) => (current === id ? null : id));
	}, []);

	return (
		<ButtonGroup>
			{stances.map((stance) => (
				<StanceButton key={stance.id} stance={stance} active={active === stance.id} onToggle={handleToggle} />
			))}
		</ButtonGroup>
	);
}

interface StanceButtonProps {
	readonly stance: Stance;
	readonly active: boolean;
	readonly onToggle: (id: string) => void;
}

/** One stance; pressing it toggles it. */
function StanceButton({ stance, active, onToggle }: StanceButtonProps): React.JSX.Element {
	const handleClick = useCallback((): void => {
		onToggle(stance.id);
	}, [stance.id, onToggle]);

	return (
		<Button variant={active ? "default" : "outline"} aria-pressed={active} onClick={handleClick}>
			{stance.icon}
			{stance.label}
		</Button>
	);
}
