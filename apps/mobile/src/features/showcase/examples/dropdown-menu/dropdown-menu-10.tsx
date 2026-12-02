import PlusIcon from "lucide-react-native/icons/plus";
import { Avatar } from "@workspace/ui-native/components/avatar";
import { DropdownMenu, type DropdownMenuItemData } from "@workspace/ui-native/components/dropdown-menu";
import * as React from "react";

import { ignorePress, lookupOr } from "../example-support";

interface Workspace {
	readonly value: string;
	readonly name: string;
	readonly plan: string;
}

const ACME: Workspace = { value: "acme", name: "Acme Inc.", plan: "Enterprise" };

const WORKSPACES: readonly Workspace[] = [ACME, { value: "studio", name: "Studio North", plan: "Pro" }, { value: "side", name: "Side project", plan: "Free" }];

const WORKSPACE_BY_VALUE: Readonly<Record<string, Workspace>> = Object.fromEntries(
	WORKSPACES.map((workspace: Workspace): [string, Workspace] => [workspace.value, workspace]),
);

export function DropdownMenu10Example(): React.JSX.Element {
	const [active, setActive] = React.useState("acme");
	const current = lookupOr(WORKSPACE_BY_VALUE, active, ACME);
	const items: readonly DropdownMenuItemData<string>[] = [
		...WORKSPACES.map((workspace: Workspace): DropdownMenuItemData<string> => ({
			value: workspace.value,
			label: workspace.name,
			description: workspace.plan,
			leading: <Avatar name={workspace.name} imageUrl={null} shape="rounded" size="sm" />,
			kind: "radio",
			checked: workspace.value === active,
			group: "Workspaces",
		})),
		{ value: "create", label: "Create workspace", icon: PlusIcon },
	];
	const choose = React.useCallback((value: string): void => {
		if (value === "create") {
			ignorePress();
			return;
		}
		setActive(value);
	}, []);
	return <DropdownMenu label={current.name} leading={<Avatar name={current.name} imageUrl={null} shape="rounded" size="sm" />} items={items} onSelect={choose} />;
}
