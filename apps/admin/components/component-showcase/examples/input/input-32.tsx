import * as React from "react";
import { Field, FieldDescription, FieldError } from "@workspace/ui/components/field";
import { Input } from "@workspace/ui/components/input";

export function Input32Example(): React.JSX.Element {
	return (
		<div className="flex w-full max-w-xs flex-col gap-6">
			<Field>
				<Input id="floating-label-name" label="Full name" placeholder="Ada Lovelace" autoComplete="name" />
				<FieldDescription>The label rests in the box, and rises onto the border when you type.</FieldDescription>
			</Field>
			<Field>
				<Input id="floating-label-company" label="Company" defaultValue="Analytical Engines Ltd" />
			</Field>
			<Field data-invalid="true">
				<Input id="floating-label-email" label="Email" type="email" defaultValue="ada@" aria-invalid="true" aria-describedby="floating-label-email-error" />
				<FieldError id="floating-label-email-error">Please enter a valid email address.</FieldError>
			</Field>
			<Field>
				<Input id="floating-label-disabled" label="Workspace" defaultValue="Engines" disabled />
			</Field>
		</div>
	);
}
