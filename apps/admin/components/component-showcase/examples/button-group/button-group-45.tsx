"use client";

import type * as React from "react";
import { Code2Icon, GlobeIcon, TestTube2Icon } from "lucide-react";
import { useCallback, useState } from "react";

import { cn } from "@workspace/ui/lib/core/utils";
import { Button } from "@workspace/ui/components/button";
import { ButtonGroup, ButtonGroupText } from "@workspace/ui/components/button-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@workspace/ui/components/tooltip";

interface Environment {
	readonly id: string;
	readonly label: string;
	readonly tooltip: string;
	readonly icon: React.JSX.Element;
}

const environments: readonly Environment[] = [
	{
		id: "development",
		label: "Dev",
		tooltip: "Local development environment",
		icon: <Code2Icon aria-hidden="true" />,
	},
	{
		id: "staging",
		label: "Staging",
		tooltip: "Pre-production mirror",
		icon: <TestTube2Icon aria-hidden="true" />,
	},
	{
		id: "production",
		label: "Production",
		tooltip: "Live environment — affects real users",
		icon: <GlobeIcon aria-hidden="true" />,
	},
];

interface EnvironmentButtonProps {
	readonly env: Environment;
	readonly active: boolean;
	readonly onSelect: (id: string) => void;
}

/** One environment with its tooltip; pressing it makes it the active one. */
function EnvironmentButton({ env, active, onSelect }: EnvironmentButtonProps): React.JSX.Element {
	const handleClick = useCallback((): void => {
		onSelect(env.id);
	}, [env.id, onSelect]);

	return (
		<Tooltip>
			<TooltipTrigger
				render={
					<Button variant="outline" className={cn(active ? "bg-muted" : "")} aria-pressed={active} onClick={handleClick}>
						{env.icon}
						{env.label}
					</Button>
				}
			/>
			<TooltipContent>{env.tooltip}</TooltipContent>
		</Tooltip>
	);
}

export function ButtonGroup45Example(): React.JSX.Element {
	const [active, setActive] = useState<string>("development");

	return (
		<ButtonGroup>
			{environments.map((env) => (
				<EnvironmentButton key={env.id} env={env} active={active === env.id} onSelect={setActive} />
			))}
			{active === "production" ? (
				<ButtonGroupText className="bg-transparent">
					<div className="size-1.5 rounded-full bg-success" />
					<span>Live</span>
				</ButtonGroupText>
			) : null}
		</ButtonGroup>
	);
}
