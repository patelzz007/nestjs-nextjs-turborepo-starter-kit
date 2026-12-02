"use client";

// The tree the Do / Don't pairs show: a headless-tree over a fixed map of rows, every folder open.

import { hotkeysCoreFeature, syncDataLoaderFeature } from "@headless-tree/core";
import { useTree } from "@headless-tree/react";
import { Tree, TreeItem, TreeItemLabel } from "@workspace/ui/components/tree";
import * as React from "react";

/** One row: its name and, for a folder, its children's ids. */
export interface GuidelineTreeRow {
	readonly name: string;
	readonly children?: readonly string[] | undefined;
}

const INDENT = 20;

export interface GuidelineTreeProps {
	readonly rows: Readonly<Record<string, GuidelineTreeRow>>;
	readonly rootId: string;
	/** The tree's accessible name; none when the example shows a nameless tree. */
	readonly label?: string | undefined;
}

/** The row for an id. Every id the tree asks for comes from `rows` itself, so a miss is a typo in the data. */
export function lookupGuidelineRow(rows: Readonly<Record<string, GuidelineTreeRow>>, itemId: string): GuidelineTreeRow {
	const row = rows[itemId];
	if (row === undefined) {
		throw new Error(`Unknown tree row: ${itemId}`);
	}
	return row;
}

/** The ids under a row; none for a leaf. */
export function guidelineRowChildren(rows: Readonly<Record<string, GuidelineTreeRow>>, itemId: string): string[] {
	return [...(lookupGuidelineRow(rows, itemId).children ?? [])];
}

export function GuidelineTree({ rows, rootId, label }: GuidelineTreeProps): React.JSX.Element {
	const lookup = React.useCallback((itemId: string): GuidelineTreeRow => lookupGuidelineRow(rows, itemId), [rows]);
	const children = React.useCallback((itemId: string): string[] => guidelineRowChildren(rows, itemId), [rows]);
	const folders = React.useMemo(
		(): string[] =>
			Object.entries(rows)
				.filter(([, row]: [string, GuidelineTreeRow]): boolean => (row.children?.length ?? 0) > 0)
				.map(([id]: [string, GuidelineTreeRow]): string => id),
		[rows],
	);
	const tree = useTree<GuidelineTreeRow>({
		initialState: { expandedItems: folders },
		indent: INDENT,
		rootItemId: rootId,
		getItemName: (item) => item.getItemData().name,
		isItemFolder: (item) => (item.getItemData().children?.length ?? 0) > 0,
		dataLoader: {
			getItem: lookup,
			getChildren: children,
		},
		features: [syncDataLoaderFeature, hotkeysCoreFeature],
	});
	return (
		<div className="w-full max-w-xs">
			<Tree indent={INDENT} tree={tree} aria-label={label}>
				{tree.getItems().map((item): React.JSX.Element => (
					<TreeItem key={item.getId()} item={item}>
						<TreeItemLabel />
					</TreeItem>
				))}
			</Tree>
		</div>
	);
}
