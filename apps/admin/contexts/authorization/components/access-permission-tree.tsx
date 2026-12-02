"use client";

import { isRedundantResourceLabel } from "@/contexts/authorization/lib/permission-label-utils";
import type { PermissionTreeGroupNode, PermissionTreeLeaf, PermissionTreeResourceNode } from "@/contexts/authorization/lib/build-permission-tree";
import { Badge } from "@workspace/ui/components/badge";
import { Checkbox } from "@workspace/ui/components/checkbox";
import { Label } from "@workspace/ui/components/label";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@workspace/ui/components/collapsible";
import { cn } from "@workspace/ui/lib/core/utils";
import { ChevronRight, FolderTree, Layers3 } from "lucide-react";
import * as React from "react";

/** How the leaves read and act: a read-only hierarchy, or checkboxes that grant and revoke. */
interface PermissionTreeSelection {
	readonly selectable: boolean;
	readonly selectedPermissionIds: ReadonlySet<string> | undefined;
	readonly inheritedPermissionIds: ReadonlySet<string> | undefined;
	readonly onTogglePermission: ((permissionId: string, selected: boolean) => void) | undefined;
	readonly toggleDisabled: boolean;
}

export interface AccessPermissionTreeProps {
	readonly groups: readonly PermissionTreeGroupNode[];
	readonly emptyMessage?: string | undefined;
	readonly defaultOpen?: boolean | undefined;
	readonly selectable?: boolean | undefined;
	readonly selectedPermissionIds?: ReadonlySet<string> | undefined;
	readonly inheritedPermissionIds?: ReadonlySet<string> | undefined;
	readonly onTogglePermission?: ((permissionId: string, selected: boolean) => void) | undefined;
	readonly toggleDisabled?: boolean | undefined;
}

type PermissionTreeDisplay =
	| { readonly kind: "flat"; readonly permissions: readonly PermissionTreeLeaf[] }
	| { readonly kind: "nested"; readonly resources: readonly PermissionTreeResourceNode[] };

/** A group holding one resource named like the group lists its actions directly; any other group nests its resources. */
function resolveGroupDisplay(groupNode: PermissionTreeGroupNode): PermissionTreeDisplay {
	const [onlyResource, ...otherResources] = groupNode.resources;
	if (onlyResource !== undefined && otherResources.length === 0 && isRedundantResourceLabel(groupNode.group, onlyResource.resource)) {
		return { kind: "flat", permissions: onlyResource.permissions };
	}
	return { kind: "nested", resources: groupNode.resources };
}

/** How many of `permissions` are granted directly. */
function countSelected(permissions: readonly PermissionTreeLeaf[], selectedPermissionIds: ReadonlySet<string> | undefined): number {
	return permissions.filter((permission) => selectedPermissionIds?.has(permission.id) ?? false).length;
}

interface AccessPermissionTreeLeafProps {
	readonly permission: PermissionTreeLeaf;
	readonly selection: PermissionTreeSelection;
}

function AccessPermissionTreeLeaf({ permission, selection }: AccessPermissionTreeLeafProps): React.JSX.Element {
	const { selectable, onTogglePermission, toggleDisabled } = selection;
	const inputId = `permission-${permission.id}`;
	const selected = selection.selectedPermissionIds?.has(permission.id) ?? false;
	const inherited = selection.inheritedPermissionIds?.has(permission.id) ?? false;

	const handleCheckedChange = React.useCallback(
		(checked: boolean): void => {
			onTogglePermission?.(permission.id, checked);
		},
		[onTogglePermission, permission.id],
	);

	return (
		<div
			role="treeitem"
			aria-selected={selectable ? selected : undefined}
			className={cn(
				"flex items-start gap-3 rounded-md border px-3 py-3 transition-colors",
				selectable && selected ? "border-primary/30 bg-primary/5" : "border-border/70 bg-background",
			)}>
			{selectable ? <Checkbox id={inputId} checked={selected} disabled={toggleDisabled} onCheckedChange={handleCheckedChange} className="mt-0.5 shrink-0" /> : null}
			<div className="min-w-0 flex-1 space-y-1.5">
				<div className="flex flex-wrap items-center gap-2">
					{selectable ? (
						<Label htmlFor={inputId} className="cursor-pointer font-mono text-xs tracking-wide text-foreground">
							{permission.action}
						</Label>
					) : (
						<Badge variant="outline" className="font-mono text-[11px] tracking-wide">
							{permission.action}
						</Badge>
					)}
					{inherited && !selected ? (
						<Badge variant="secondary" className="text-[10px]">
							Via role
						</Badge>
					) : null}
				</div>
				{permission.description === null || permission.description.length === 0 ? null : (
					<p className="text-sm leading-relaxed text-muted-foreground">{permission.description}</p>
				)}
			</div>
		</div>
	);
}

interface AccessPermissionTreeLeafListProps {
	readonly permissions: readonly PermissionTreeLeaf[];
	readonly selection: PermissionTreeSelection;
}

function AccessPermissionTreeLeafList({ permissions, selection }: AccessPermissionTreeLeafListProps): React.JSX.Element {
	return (
		<div className={cn("grid gap-2", selection.selectable ? "grid-cols-1" : "sm:grid-cols-2")}>
			{permissions.map((permission) => (
				<AccessPermissionTreeLeaf key={permission.id} permission={permission} selection={selection} />
			))}
		</div>
	);
}

interface AccessPermissionTreeResourceProps {
	readonly resourceNode: PermissionTreeResourceNode;
	readonly defaultOpen: boolean;
	readonly selection: PermissionTreeSelection;
}

function AccessPermissionTreeResource({ resourceNode, defaultOpen, selection }: AccessPermissionTreeResourceProps): React.JSX.Element {
	const [open, setOpen] = React.useState(defaultOpen);
	const selectedCount: number = countSelected(resourceNode.permissions, selection.selectedPermissionIds);

	return (
		<div role="treeitem" aria-expanded={open} aria-selected={false} className="overflow-hidden rounded-md border border-border/70 bg-background">
			<Collapsible open={open} onOpenChange={setOpen}>
				<CollapsibleTrigger className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-muted/40 [&[data-panel-open]]:bg-muted/20">
					<ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open ? "rotate-90" : "")} />
					<Layers3 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
					<span className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{resourceNode.resource}</span>
					<Badge variant="secondary" className="shrink-0">
						{selection.selectable && selectedCount > 0 ? `${String(selectedCount)}/${String(resourceNode.permissions.length)}` : String(resourceNode.permissions.length)}
					</Badge>
				</CollapsibleTrigger>
				<CollapsibleContent className="space-y-2 border-t border-border/60 bg-muted/10 px-3 py-3">
					<AccessPermissionTreeLeafList permissions={resourceNode.permissions} selection={selection} />
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}

interface AccessPermissionTreeGroupProps {
	readonly groupNode: PermissionTreeGroupNode;
	readonly defaultOpen: boolean;
	readonly selection: PermissionTreeSelection;
}

function AccessPermissionTreeGroup({ groupNode, defaultOpen, selection }: AccessPermissionTreeGroupProps): React.JSX.Element {
	const [open, setOpen] = React.useState(defaultOpen);
	const display: PermissionTreeDisplay = resolveGroupDisplay(groupNode);
	const permissions: readonly PermissionTreeLeaf[] = groupNode.resources.flatMap((resourceNode) => resourceNode.permissions);
	const permissionCount: number = permissions.length;
	const selectedCount: number = countSelected(permissions, selection.selectedPermissionIds);
	const showsSelection: boolean = selection.selectable && selectedCount > 0;

	return (
		<div role="treeitem" aria-expanded={open} aria-selected={false} className="overflow-hidden rounded-lg border border-border/80 bg-card shadow-sm">
			<Collapsible open={open} onOpenChange={setOpen}>
				<CollapsibleTrigger className="flex w-full items-center gap-3 px-4 py-3.5 text-left hover:bg-muted/30 [&[data-panel-open]]:bg-muted/20">
					<ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open ? "rotate-90" : "")} />
					<div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
						<FolderTree className="size-4" aria-hidden="true" />
					</div>
					<div className="min-w-0 flex-1">
						<p className="truncate text-sm font-semibold text-foreground">{groupNode.group}</p>
						<p className="text-xs text-muted-foreground">
							{showsSelection
								? `${String(selectedCount)} of ${String(permissionCount)} granted directly`
								: `${String(permissionCount)} permission${permissionCount === 1 ? "" : "s"}`}
						</p>
					</div>
					<Badge variant={showsSelection ? "default" : "secondary"} className="shrink-0">
						{showsSelection ? `${String(selectedCount)}/${String(permissionCount)}` : String(permissionCount)}
					</Badge>
				</CollapsibleTrigger>
				<CollapsibleContent className="space-y-3 border-t border-border/70 bg-muted/10 px-4 py-4">
					{display.kind === "flat" ? (
						<AccessPermissionTreeLeafList permissions={display.permissions} selection={selection} />
					) : (
						display.resources.map((resourceNode) => (
							<AccessPermissionTreeResource key={`${groupNode.group}-${resourceNode.resource}`} resourceNode={resourceNode} defaultOpen={defaultOpen} selection={selection} />
						))
					)}
				</CollapsibleContent>
			</Collapsible>
		</div>
	);
}

/**
 * Nested group → resource → action tree for permission lists on the user detail page: read-only, or with a checkbox
 * per action to grant and revoke it directly.
 */
export const AccessPermissionTree = React.forwardRef<HTMLDivElement, AccessPermissionTreeProps>(function AccessPermissionTree(
	{
		groups,
		emptyMessage = "No permissions.",
		defaultOpen = false,
		selectable = false,
		selectedPermissionIds,
		inheritedPermissionIds,
		onTogglePermission,
		toggleDisabled = false,
	},
	ref,
): React.JSX.Element {
	const selection = React.useMemo(
		(): PermissionTreeSelection => ({ selectable, selectedPermissionIds, inheritedPermissionIds, onTogglePermission, toggleDisabled }),
		[inheritedPermissionIds, onTogglePermission, selectable, selectedPermissionIds, toggleDisabled],
	);

	if (groups.length === 0) {
		return (
			<p ref={ref} className="rounded-md border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
				{emptyMessage}
			</p>
		);
	}

	return (
		<div ref={ref} role="tree" aria-label={selectable ? "Direct permission grants" : "Permission hierarchy"} className="space-y-4">
			{groups.map((groupNode) => (
				<AccessPermissionTreeGroup key={groupNode.group} groupNode={groupNode} defaultOpen={defaultOpen} selection={selection} />
			))}
		</div>
	);
});
