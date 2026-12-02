"use client";

import type * as React from "react";
import { BrainIcon, FlaskConicalIcon, ZapIcon } from "lucide-react";
import { useCallback, useState } from "react";
import { Badge, type BadgeProps } from "@workspace/ui/components/badge";

import { cn } from "@workspace/ui/lib/core/utils";
import { Button } from "@workspace/ui/components/button";
import { ButtonGroup } from "@workspace/ui/components/button-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip";

interface Model {
	readonly id: string;
	readonly label: string;
	readonly badge: string;
	readonly badgeVariant: BadgeProps["variant"];
	readonly tooltip: string;
	readonly icon: React.JSX.Element;
}

const models: readonly Model[] = [
	{
		id: "gpt4o",
		label: "GPT-4o",
		badge: "Fast",
		badgeVariant: "success-light",
		tooltip: "128k context, fastest response",
		icon: <ZapIcon aria-hidden="true" />,
	},
	{
		id: "claude",
		label: "Claude",
		badge: "Pro",
		badgeVariant: "info-light",
		tooltip: "200k context, best for analysis",
		icon: <BrainIcon aria-hidden="true" />,
	},
	{
		id: "gemini",
		label: "Gemini",
		badge: "Preview",
		badgeVariant: "warning-light",
		tooltip: "1M context, experimental",
		icon: <FlaskConicalIcon aria-hidden="true" />,
	},
];

interface ModelButtonProps {
	readonly model: Model;
	readonly active: boolean;
	readonly onSelect: (id: string) => void;
}

/** One model with its tooltip; pressing it makes it the active one. */
function ModelButton({ model, active, onSelect }: ModelButtonProps): React.JSX.Element {
	const handleClick = useCallback((): void => {
		onSelect(model.id);
	}, [model.id, onSelect]);

	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button variant="outline" className={cn(active ? "bg-muted" : "")} aria-pressed={active} onClick={handleClick}>
						{model.icon}
						{model.label}
						<Badge variant={model.badgeVariant} size="xs">
							{model.badge}
						</Badge>
					</Button>
				}
			/>
			<TooltipContent>{model.tooltip}</TooltipContent>
		</Tooltip>
	);
}

export function ButtonGroup41Example(): React.JSX.Element {
	const [active, setActive] = useState<string>("claude");

	return (
		<ButtonGroup>
			{models.map((model) => (
				<ModelButton key={model.id} model={model} active={active === model.id} onSelect={setActive} />
			))}
		</ButtonGroup>
	);
}
