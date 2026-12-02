"use client";

import * as React from "react";
import { ArrowUpIcon, ChevronDownIcon, GlobeIcon, MicIcon, PlusIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu";
import { Field } from "@workspace/ui/components/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@workspace/ui/components/input-group";
import { Kbd } from "@workspace/ui/components/kbd";

interface ChoiceMenuItemProps {
	readonly choice: string;
	readonly onChoose: (choice: string) => void;
	readonly children: React.ReactNode;
}

/** A menu row that reports its own choice, so the menu binds one stable handler. */
function ChoiceMenuItem({ choice, onChoose, children }: ChoiceMenuItemProps): React.JSX.Element {
	const handleClick = useCallback((): void => {
		onChoose(choice);
	}, [choice, onChoose]);

	return <DropdownMenuItem onClick={handleClick}>{children}</DropdownMenuItem>;
}

export function InputGroup18Example(): React.JSX.Element {
	const [model, setModel] = useState("GPT-4o");

	return (
		<Field className="max-w-xs">
			<InputGroup>
				<InputGroupTextarea placeholder="Ask AI anything..." className="min-h-24 pb-12" />
				<InputGroupAddon align="block-end">
					<div className="flex items-center gap-1">
						<InputGroupButton variant="ghost" size="icon-xs">
							<PlusIcon className="size-4" />
						</InputGroupButton>
						<InputGroupButton variant="ghost" size="icon-xs">
							<MicIcon className="size-4" />
						</InputGroupButton>
						<InputGroupButton variant="ghost" className="h-7 px-2 text-xs">
							<GlobeIcon className="mr-1 size-3.5" />
							Search
						</InputGroupButton>
						<DropdownMenu>
							<DropdownMenuTrigger render={<InputGroupButton variant="ghost" className="h-7 px-2 text-xs" />}>
								<Kbd className="rounded-sm border border-border">Σ</Kbd>
								{model}
								<ChevronDownIcon className="ml-1 size-3.5 opacity-60" />
							</DropdownMenuTrigger>
							<DropdownMenuContent align="start" className="min-w-32">
								<ChoiceMenuItem choice="GPT-4o" onChoose={setModel}>
									GPT-4o
								</ChoiceMenuItem>
								<ChoiceMenuItem choice="GPT-4" onChoose={setModel}>
									GPT-4
								</ChoiceMenuItem>
								<ChoiceMenuItem choice="Claude 3.5" onChoose={setModel}>
									Claude 3.5
								</ChoiceMenuItem>
							</DropdownMenuContent>
						</DropdownMenu>
					</div>
					<InputGroupButton variant="default" size="icon-xs" className="ml-auto">
						<ArrowUpIcon className="size-4" />
					</InputGroupButton>
				</InputGroupAddon>
			</InputGroup>
		</Field>
	);
}
