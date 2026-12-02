import { cn } from "@workspace/ui/lib/core/utils";
import * as React from "react";

import { isLowStock, percentLeft } from "@/contexts/rewards/lib/reward-stock";

export interface RewardInventoryBarProps {
	readonly remaining: number;
	readonly total: number;
	readonly className?: string;
	readonly compact?: boolean;
}

/** Scarcity indicator for consumer rewards. */
export function RewardInventoryBar({ remaining, total, className, compact = false }: RewardInventoryBarProps): React.JSX.Element {
	const barWidth = `${String(percentLeft(remaining, total))}%`;
	const isLow = isLowStock(remaining, total);

	if (compact) {
		return (
			<div className={cn("flex min-w-[4.5rem] items-center gap-2", className)}>
				{/* Decorative: the text beside it states the count. */}
				<div aria-hidden="true" className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
					<div
						className={cn("h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none", isLow ? "bg-warning" : "bg-primary")}
						style={{ width: barWidth }}
					/>
				</div>
				<span className="shrink-0 text-xs text-muted-foreground tabular-nums">{remaining} left</span>
			</div>
		);
	}

	return (
		<div className={cn("space-y-1.5", className)}>
			<div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
				<span>Availability</span>
				<span className="tabular-nums">
					{remaining} of {total} left
				</span>
			</div>
			<div aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-muted">
				<div
					className={cn("h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none", isLow ? "bg-warning" : "bg-primary")}
					style={{ width: barWidth }}
				/>
			</div>
		</div>
	);
}
