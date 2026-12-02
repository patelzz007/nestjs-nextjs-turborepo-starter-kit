"use client";

import * as React from "react";
import { PasswordInput } from "@workspace/ui/components/password-input";

export function PasswordInput2Example(): React.JSX.Element {
	const [password, setPassword] = React.useState<string>("");

	const handleChange = React.useCallback((event: React.ChangeEvent<HTMLInputElement>): void => {
		setPassword(event.currentTarget.value);
	}, []);

	return (
		<div className="flex w-full max-w-xs flex-col gap-1.5">
			<PasswordInput id="floating-label-password" label="Password" value={password} onChange={handleChange} autoComplete="new-password" />
		</div>
	);
}
