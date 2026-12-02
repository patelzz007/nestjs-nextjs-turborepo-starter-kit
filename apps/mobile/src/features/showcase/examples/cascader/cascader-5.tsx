import { Avatar } from "@workspace/ui-native/components/avatar";
import { Badge } from "@workspace/ui-native/components/badge";
import { Cascader } from "@workspace/ui-native/components/cascader";
import { cn } from "@workspace/ui-native/lib/cn";
import type { CascaderNode } from "@workspace/ui-native/lib/cascader";
import * as React from "react";
import { View } from "react-native";

interface Member {
	readonly id: string;
	readonly name: string;
	readonly online: boolean;
	readonly level: string;
}

const AVA: Member = { id: "ava", name: "Ava Patel", online: true, level: "Senior" };
const BEN: Member = { id: "ben", name: "Ben Ortiz", online: false, level: "Mid" };
const CHLOE: Member = { id: "chloe", name: "Chloe Kim", online: true, level: "Lead" };
const DAN: Member = { id: "dan", name: "Dan Rossi", online: false, level: "Junior" };

const MEMBERS: Readonly<Record<string, Member>> = Object.fromEntries([AVA, BEN, CHLOE, DAN].map((member: Member): [string, Member] => [member.id, member]));

/** A member's face with an online or away dot. */
function Face({ member }: { readonly member: Member }): React.JSX.Element {
	return (
		<View>
			<Avatar name={member.name} imageUrl={null} size="sm" />
			<View className={cn("absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-popover", member.online ? "bg-success" : "bg-muted-foreground")} />
		</View>
	);
}

function memberNode(member: Member): CascaderNode {
	return { value: member.id, label: member.name, description: member.online ? "Online" : "Away", icon: <Face member={member} /> };
}

const TEAMS: readonly CascaderNode[] = [
	{ value: "design", label: "Design", count: 2, children: [memberNode(AVA), memberNode(BEN)] },
	{ value: "engineering", label: "Engineering", count: 2, children: [memberNode(CHLOE), memberNode(DAN)] },
];

/** The member's seniority, after the name. */
function SeniorityChip(node: CascaderNode): React.ReactNode {
	const level = MEMBERS[node.value]?.level;
	return level === undefined ? null : <Badge label={level} size="sm" />;
}

export function Cascader5Example(): React.JSX.Element {
	const [value, setValue] = React.useState<string | null>("chloe");
	return <Cascader label="Assignee" items={TEAMS} value={value} onChange={setValue} renderTrailing={SeniorityChip} display="leaf" />;
}
