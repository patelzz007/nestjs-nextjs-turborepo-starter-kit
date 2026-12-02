"use client";

import type * as React from "react";
import { BarChart2Icon, CircleHelpIcon, LayoutDashboardIcon, SettingsIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { cn } from "@workspace/ui/lib/core/utils";
import { Button } from "@workspace/ui/components/button";
import { ButtonGroup } from "@workspace/ui/components/button-group";

interface NavItem {
	readonly id: string;
	readonly label: string;
	readonly icon: React.JSX.Element;
}

const navItems: readonly NavItem[] = [
	{
		id: "dashboard",
		label: "Dashboard",
		icon: <LayoutDashboardIcon aria-hidden="true" />,
	},
	{
		id: "analytics",
		label: "Analytics",
		icon: <BarChart2Icon aria-hidden="true" />,
	},
	{
		id: "settings",
		label: "Settings",
		icon: <SettingsIcon aria-hidden="true" />,
	},
	{
		id: "help",
		label: "Help",
		icon: <CircleHelpIcon aria-hidden="true" />,
	},
];

interface NavButtonProps {
	readonly item: NavItem;
	readonly active: boolean;
	readonly onSelect: (id: string) => void;
}

/** One navigation entry; pressing it makes it the current page. */
function NavButton({ item, active, onSelect }: NavButtonProps): React.JSX.Element {
	const handleClick = useCallback((): void => {
		onSelect(item.id);
	}, [item.id, onSelect]);

	return (
		<Button variant="outline" className={cn("justify-start", active ? "bg-muted" : "")} aria-current={active ? "page" : undefined} onClick={handleClick}>
			{item.icon}
			{item.label}
		</Button>
	);
}

export function ButtonGroup49Example(): React.JSX.Element {
	const [active, setActive] = useState<string>("dashboard");

	return (
		<ButtonGroup orientation="vertical">
			{navItems.map((item) => (
				<NavButton key={item.id} item={item} active={active === item.id} onSelect={setActive} />
			))}
		</ButtonGroup>
	);
}
