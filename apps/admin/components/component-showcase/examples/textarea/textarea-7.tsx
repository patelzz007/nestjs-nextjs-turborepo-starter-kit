import * as React from "react";
import { Field } from "@workspace/ui/components/field";
import { Textarea } from "@workspace/ui/components/textarea";

export function Textarea7Example(): React.JSX.Element {
	return (
		<div className="flex w-full max-w-xs flex-col gap-6">
			<Field>
				<Textarea id="floating-label-message" label="Message" placeholder="Write a few lines…" rows={3} />
			</Field>
			<Field>
				<Textarea id="floating-label-notes" label="Notes" defaultValue={"Ships on Monday.\nCall before delivery."} rows={3} />
			</Field>
		</div>
	);
}
