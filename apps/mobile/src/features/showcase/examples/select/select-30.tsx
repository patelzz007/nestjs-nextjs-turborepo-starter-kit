import { Badge, type BadgeTone, type BadgeVariant } from "@workspace/ui-native/components/badge";
import { SelectField, type SelectOption } from "@workspace/ui-native/components/select-field";
import * as React from "react";

import { lookupOr } from "../example-support";

interface Priority {
	readonly value: string;
	readonly label: string;
	readonly tone: BadgeTone;
	readonly variant: BadgeVariant;
}

const NO_PRIORITY: Priority = { value: "none", label: "No Priority", tone: "neutral", variant: "outline" };

const PRIORITIES: readonly Priority[] = [
	NO_PRIORITY,
	{ value: "low", label: "Low", tone: "info", variant: "soft" },
	{ value: "medium", label: "Medium", tone: "warning", variant: "soft" },
	{ value: "high", label: "High", tone: "warning", variant: "solid" },
	{ value: "urgent", label: "Urgent", tone: "destructive", variant: "solid" },
];

const PRIORITY_BY_VALUE: Readonly<Record<string, Priority>> = Object.fromEntries(PRIORITIES.map((priority: Priority): [string, Priority] => [priority.value, priority]));

const OPTIONS: readonly SelectOption<string>[] = PRIORITIES.map((priority: Priority): SelectOption<string> => ({
	value: priority.value,
	label: priority.label,
	leading: <Badge label={priority.label.slice(0, 1)} tone={priority.tone} variant={priority.variant} size="sm" />,
}));

/** The field shows the chosen priority as its badge. */
function PriorityBadge(option: SelectOption<string>): React.JSX.Element {
	const priority = lookupOr(PRIORITY_BY_VALUE, option.value, NO_PRIORITY);
	return <Badge label={option.label} tone={priority.tone} variant={priority.variant} />;
}

export function Select30Example(): React.JSX.Element {
	const [value, setValue] = React.useState<string | null>("medium");
	return <SelectField label="Priority" options={OPTIONS} value={value} onChange={setValue} renderValue={PriorityBadge} />;
}
