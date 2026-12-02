"use client";

import * as React from "react";
import { FileTextIcon, SmilePlusIcon } from "lucide-react";
import {
	EmojiPicker,
	EmojiPickerCategories,
	EmojiPickerContent,
	EmojiPickerFooter,
	EmojiPickerHeader,
	EmojiPickerList,
	EmojiPickerPreview,
	EmojiPickerSearch,
	EmojiPickerSkinTone,
	EmojiPickerTrigger,
	EmojiPickerValue,
	useEmojiPicker,
} from "@workspace/ui/components/emoji-picker";

import { Avatar, AvatarFallback, AvatarImage } from "@workspace/ui/components/avatar";
import { Badge } from "@workspace/ui/components/badge";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@workspace/ui/components/breadcrumb";
import { Button } from "@workspace/ui/components/button";
import { Card, CardContent, CardHeader } from "@workspace/ui/components/card";
import { PopoverTitle } from "@workspace/ui/components/popover";
import { Separator } from "@workspace/ui/components/separator";
import { requireCurrent } from "@workspace/ui/lib/core/ref-current";
import Link from "next/link";

import { SHOWCASE_ROUTES } from "@/components/component-showcase/showcase-routes";
import { ROUTES } from "@/lib/routes";

const RANDOM_CATEGORIES: ReadonlySet<string> = new Set<string>(["nature", "food", "travel", "activities", "objects"]);

/** What the trigger draws as its icon: the picked emoji, or the add-icon glyph. */
const ICON_MARK_SELECTOR = "svg, [data-slot=emoji-picker-value]";

/* Rendered inside the picker for its loaded emoji and its select(), so
   Random commits and closes the popover exactly like a click on a cell. */
interface IconMenuTitleProps {
	readonly titleId: string;
}

function IconMenuTitle({ titleId }: IconMenuTitleProps): React.JSX.Element {
	const { emojis, value, select, clear, setOpen } = useEmojiPicker();

	/* Objects, places, food and nature make page icons. Faces read as a mood,
	   symbols as a status ("Black square button") and flags render as
	   letters on Windows. */
	const handleRandom = React.useCallback((): void => {
		const pool = emojis.filter((emoji) => RANDOM_CATEGORIES.has(emoji.category));
		const index = Math.floor(Math.random() * pool.length);
		// One emoji from the pool; an empty pool (nothing loaded in those categories) picks nothing.
		for (const pick of pool.slice(index, index + 1)) {
			select(pick);
		}
	}, [emojis, select]);

	/* Closing hands focus back to the trigger, the same button now reading Add icon. */
	const handleRemove = React.useCallback((): void => {
		clear();
		setOpen(false);
	}, [clear, setOpen]);

	return (
		<div className="flex items-center justify-between gap-2 px-(--emoji-picker-padding) pt-(--emoji-picker-padding)">
			<PopoverTitle id={titleId}>Icon</PopoverTitle>
			<div className="flex items-center gap-1">
				<Button type="button" variant="ghost" size="sm" disabled={emojis.length === 0} onClick={handleRandom}>
					Random
				</Button>
				<Button type="button" variant="ghost" size="sm" disabled={value === null || value === ""} onClick={handleRemove}>
					Remove
				</Button>
			</div>
		</div>
	);
}

export function EmojiPicker4Example(): React.JSX.Element {
	const titleId = React.useId();
	/* Preselected: the page already has a stored icon, kept as the emoji
     itself so it fits a plain text column. */
	const [icon, setIcon] = React.useState<string | null>("🎯");
	const slotRef = React.useRef<HTMLDivElement>(null);
	/* Both states render the same trigger in the same place, so this is one node throughout. */
	const triggerRef = React.useRef<HTMLButtonElement>(null);
	const hasIcon = icon !== null && icon !== "";

	/* Every style pads a ghost button differently, so the pull is read off the
     button: it puts the glyph, not the box, on the title's edge. The trigger
     stays one node across both states, and each swap resizes it. */
	React.useLayoutEffect((): (() => void) => {
		const slot = requireCurrent(slotRef, "icon slot");
		const button = requireCurrent(triggerRef, "icon trigger");
		const observer = new ResizeObserver((): void => {
			// The trigger always draws one mark: the emoji, or the add-icon glyph.
			for (const mark of Array.from(button.querySelectorAll(ICON_MARK_SELECTOR)).slice(0, 1)) {
				const box = button.getBoundingClientRect();
				const glyph = mark.getBoundingClientRect();
				const inset = getComputedStyle(slot).direction === "rtl" ? box.right - glyph.right : glyph.left - box.left;
				slot.style.marginInlineStart = `${String(-inset)}px`;
			}
		});
		observer.observe(button);
		return (): void => {
			observer.disconnect();
		};
	}, []);

	return (
		<EmojiPicker value={icon} onValueChange={setIcon} aria-label="Page icon">
			<Card className="w-full max-w-xl">
				<CardHeader>
					<Breadcrumb>
						<BreadcrumbList>
							<BreadcrumbItem>
								<BreadcrumbLink render={<Link href={ROUTES.home} />}>Workspace</BreadcrumbLink>
							</BreadcrumbItem>
							<BreadcrumbSeparator />
							<BreadcrumbItem>
								<BreadcrumbLink render={<Link href={SHOWCASE_ROUTES.index} />}>Projects</BreadcrumbLink>
							</BreadcrumbItem>
							<BreadcrumbSeparator />
							<BreadcrumbItem>
								<BreadcrumbPage>
									{/* A fixed box, so the name stays put when the icon is
                      removed and a plain document glyph takes its place. The
                      emoji is set at the icon's 16px, not the crumb's text
                      size, so both read the same size in every style. */}
									<span className="flex items-center gap-1.5">
										<span aria-hidden="true" className="flex size-4 shrink-0 items-center justify-center text-base">
											{hasIcon ? <EmojiPickerValue /> : <FileTextIcon className="size-4" />}
										</span>
										Q4 planning
									</span>
								</BreadcrumbPage>
							</BreadcrumbItem>
						</BreadcrumbList>
					</Breadcrumb>
				</CardHeader>
				<Separator />
				<CardContent>
					<div className="flex flex-col gap-5">
						<div className="flex flex-col gap-3">
							{/* One 72px row for both states, so the title never moves.
                  -ms-1.5 is the stored icon's pull, for the server render. */}
							<div ref={slotRef} className="-ms-1.5 flex h-18 items-end">
								{hasIcon ? (
									<EmojiPickerTrigger ref={triggerRef} variant="ghost" className="size-18">
										{/* The value draws at the font size around it, custom
                        image emoji included. */}
										<span className="text-6xl">
											<EmojiPickerValue />
										</span>
									</EmojiPickerTrigger>
								) : (
									/* Still the one trigger, so the popover keeps its anchor
                     and focus its target. The label matches the text. */
									<EmojiPickerTrigger ref={triggerRef} variant="ghost" size="sm" aria-label="Add icon">
										<SmilePlusIcon data-icon="inline-start" aria-hidden="true" />
										Add icon
									</EmojiPickerTrigger>
								)}
							</div>
							<div className="flex flex-col gap-2">
								<h2 className="text-3xl font-semibold tracking-tight">Q4 planning</h2>
								<p className="text-muted-foreground">Goals, owners and launch dates for the quarter.</p>
							</div>
						</div>
						{/* The card's own type size, so the row matches the description
                in every style. Each item leads with its dot and the row is
                pulled out by dot plus gap, so the clip hides only the dot
                that starts a line: wrapped or not, none ends or opens one. */}
						<div className="overflow-x-clip">
							<div className="-ms-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-2 text-muted-foreground">
								<div className="flex items-center gap-2.5">
									<span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-muted-foreground/40" />
									<div className="flex items-center gap-2">
										<Avatar size="sm">
											<AvatarImage src="https://images.unsplash.com/photo-1519699047748-de8e457a634e?w=96&h=96&dpr=2&q=80" alt="" />
											<AvatarFallback>AO</AvatarFallback>
										</Avatar>
										<span className="font-medium text-foreground">Amara Okafor</span>
									</div>
								</div>
								<div className="flex items-center gap-2.5">
									<span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-muted-foreground/40" />
									<Badge variant="secondary">On track</Badge>
								</div>
								<div className="flex items-center gap-2.5">
									<span aria-hidden="true" className="size-1 shrink-0 rounded-full bg-muted-foreground/40" />
									<span>Edited 2 days ago</span>
								</div>
							</div>
						</div>
					</div>
				</CardContent>
			</Card>
			{/* Opens under the icon, like Notion, leaving it in view. The explicit
          labelledby keeps the twins equal: only the Base UI PopoverTitle
          names its popover on its own. */}
			<EmojiPickerContent align="start" aria-labelledby={titleId}>
				<IconMenuTitle titleId={titleId} />
				<EmojiPickerHeader>
					<EmojiPickerSearch />
				</EmojiPickerHeader>
				<EmojiPickerCategories />
				<EmojiPickerList />
				<EmojiPickerFooter>
					<EmojiPickerPreview />
					<EmojiPickerSkinTone />
				</EmojiPickerFooter>
			</EmojiPickerContent>
		</EmojiPicker>
	);
}
