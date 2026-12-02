import { Field } from "@workspace/ui-native/components/field";
import { Input } from "@workspace/ui-native/components/input";
import * as React from "react";
import { View } from "react-native";

export function Input32Example(): React.JSX.Element {
	const [name, setName] = React.useState<string>("");
	const [company, setCompany] = React.useState<string>("Analytical Engines Ltd");
	const [email, setEmail] = React.useState<string>("ada@");
	return (
		<View className="gap-5">
			<Field label="Full name" labelPlacement="floating" hint="The label rests in the box, and rises onto the border when you type.">
				<Input value={name} onChange={setName} placeholder="Ada Lovelace" autoComplete="name" />
			</Field>
			<Field label="Company" labelPlacement="floating">
				<Input value={company} onChange={setCompany} />
			</Field>
			<Field label="Email" labelPlacement="floating" error="Enter a valid email address.">
				<Input value={email} onChange={setEmail} keyboardType="email-address" autoCapitalize="none" />
			</Field>
		</View>
	);
}
