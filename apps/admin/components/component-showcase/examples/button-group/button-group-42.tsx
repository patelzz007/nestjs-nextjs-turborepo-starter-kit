"use client";

import type * as React from "react";
import { ShieldAlertIcon, ShieldCheckIcon, TargetIcon, TrendingUpIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { cn } from "@workspace/ui/lib/core/utils";
import { Button } from "@workspace/ui/components/button";
import { ButtonGroup } from "@workspace/ui/components/button-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip";

interface OrderType {
	readonly id: string;
	readonly label: string;
	readonly tooltip: string;
	readonly icon: React.JSX.Element;
}

const orderTypes: readonly OrderType[] = [
	{
		id: "market",
		label: "Market",
		tooltip: "Execute immediately at best available price",
		icon: <TrendingUpIcon aria-hidden="true" />,
	},
	{
		id: "limit",
		label: "Limit",
		tooltip: "Execute only at your specified price or better",
		icon: <TargetIcon aria-hidden="true" />,
	},
	{
		id: "stop",
		label: "Stop",
		tooltip: "Trigger a market order at stop level",
		icon: <ShieldAlertIcon aria-hidden="true" />,
	},
	{
		id: "stop-limit",
		label: "Stop-Limit",
		tooltip: "Trigger a limit order at stop level",
		icon: <ShieldCheckIcon aria-hidden="true" />,
	},
];

interface OrderTypeButtonProps {
	readonly type: OrderType;
	readonly active: boolean;
	readonly onSelect: (id: string) => void;
}

/** One order type with its tooltip; pressing it makes it the active one. */
function OrderTypeButton({ type, active, onSelect }: OrderTypeButtonProps): React.JSX.Element {
	const handleClick = useCallback((): void => {
		onSelect(type.id);
	}, [type.id, onSelect]);

	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button variant="outline" className={cn(active ? "bg-muted" : "")} aria-pressed={active} onClick={handleClick}>
						{type.icon}
						{type.label}
					</Button>
				}
			/>
			<TooltipContent className="max-w-52 text-center">{type.tooltip}</TooltipContent>
		</Tooltip>
	);
}

export function ButtonGroup42Example(): React.JSX.Element {
	const [active, setActive] = useState<string>("market");

	return (
		<ButtonGroup>
			{orderTypes.map((type) => (
				<OrderTypeButton key={type.id} type={type} active={active === type.id} onSelect={setActive} />
			))}
		</ButtonGroup>
	);
}
