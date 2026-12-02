// Leaf titles out of a two-level resource tree (groups of rows), so a bar can be
// named by the row it sits on. Shared by the gantt examples that label bars that way.

import type { GanttResource } from "@workspace/ui/components/gantt/gantt-types";

/** Leaf id to title, across every group; a group with no rows adds none. */
export function leafResourceTitles(resources: readonly GanttResource[]): ReadonlyMap<string, string> {
	return new Map(
		resources.flatMap((group: GanttResource): readonly GanttResource[] => group.children ?? []).map((leaf: GanttResource): readonly [string, string] => [leaf.id, leaf.title]),
	);
}
