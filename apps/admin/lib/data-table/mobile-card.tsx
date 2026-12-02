"use client";

import type { DataTableRowAction } from "@workspace/ui/components/data-table";
import { Button } from "@workspace/ui/components/button";
import type { RowData } from "@tanstack/react-table";
import * as React from "react";

export interface DataTableMobileCardField {
	readonly label: string;
	readonly value: React.ReactNode;
}

export interface DataTableMobileCardProps<T extends RowData> {
	readonly item: T;
	readonly title: React.ReactNode;
	readonly subtitle?: React.ReactNode;
	readonly badge?: React.ReactNode;
	readonly fields?: readonly DataTableMobileCardField[];
	readonly actions?: readonly DataTableRowAction<T>[] | undefined;
}

interface MobileCardActionButtonProps<T extends RowData> {
	readonly item: T;
	readonly action: DataTableRowAction<T>;
}

/** One row action as a full-width button: runs the action on the card's row. */
function MobileCardActionButton<T extends RowData>({ item, action }: MobileCardActionButtonProps<T>): React.JSX.Element {
	const { onSelect } = action;
	const handleClick = React.useCallback((): void => {
		void onSelect(item);
	}, [item, onSelect]);
	return (
		<Button
			variant={action.tone === "destructive" ? "destructive" : "outline"}
			size="md"
			onClick={handleClick}
			className={`w-full ${action.key === "view" || action.key === "edit" || action.key === "manage" ? "bg-black text-white hover:bg-black/90 dark:bg-white dark:text-black dark:hover:bg-white/90" : ""}`}>
			{action.icon}
			<span className="ml-2">{action.label}</span>
		</Button>
	);
}

export function DataTableMobileCard<T extends RowData>({ item, title, subtitle, badge, fields = [], actions }: DataTableMobileCardProps<T>): React.JSX.Element {
	return (
		<div className="w-full space-y-3 rounded-lg border bg-card p-4">
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0 space-y-1">
					<div className="truncate text-sm font-semibold">{title}</div>
					{subtitle !== undefined && subtitle !== null && subtitle !== "" ? <div className="truncate text-sm text-muted-foreground">{subtitle}</div> : null}
				</div>
				{badge !== undefined ? badge : null}
			</div>
			{fields.length > 0 ? (
				<div className="grid grid-cols-2 gap-2 text-sm">
					{fields.map((field, index) => (
						<div key={`${field.label}-${String(index)}`}>
							<div className="text-muted-foreground">{field.label}</div>
							<div className="font-medium">{field.value}</div>
						</div>
					))}
				</div>
			) : null}
			{actions !== undefined && actions.length > 0 ? (
				<div className="flex flex-col gap-2 border-t pt-3">
					{actions.map((action) => (
						<MobileCardActionButton key={action.key} item={item} action={action} />
					))}
				</div>
			) : null}
		</div>
	);
}
