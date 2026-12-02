"use client";

import * as React from "react";
import { ChevronDownIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@workspace/ui/components/dropdown-menu";
import { Field } from "@workspace/ui/components/field";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@workspace/ui/components/input-group";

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

export function InputGroup29Example(): React.JSX.Element {
	const [category, setCategory] = useState("Category");

	return (
		<Field className="max-w-xs">
			<InputGroup className="rounded-full">
				<InputGroupInput placeholder="Search products" className="rounded-full px-5" />
				<InputGroupAddon align="inline-end">
					<DropdownMenu>
						<DropdownMenuTrigger render={<InputGroupButton variant="ghost" className="h-7 rounded-full px-3 text-xs" />}>
							{category}
							<ChevronDownIcon className="ml-1 size-3.5 opacity-60" />
						</DropdownMenuTrigger>
						<DropdownMenuContent align="end" className="min-w-32">
							<ChoiceMenuItem choice="Electronics" onChoose={setCategory}>
								Electronics
							</ChoiceMenuItem>
							<ChoiceMenuItem choice="Clothing" onChoose={setCategory}>
								Clothing
							</ChoiceMenuItem>
							<ChoiceMenuItem choice="Home" onChoose={setCategory}>
								Home
							</ChoiceMenuItem>
						</DropdownMenuContent>
					</DropdownMenu>
				</InputGroupAddon>
			</InputGroup>
		</Field>
	);
}
