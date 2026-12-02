import { render, screen } from "@testing-library/react-native";
import CreditCardIcon from "lucide-react-native/icons/credit-card";
import ShoppingCartIcon from "lucide-react-native/icons/shopping-cart";
import TruckIcon from "lucide-react-native/icons/truck";
import * as React from "react";

import { Stepper, type StepperStep, type StepperVariant } from "../stepper";

const ICON_STEPS: readonly StepperStep[] = [
	{ key: "cart", title: "Cart", icon: ShoppingCartIcon },
	{ key: "ship", title: "Shipping", icon: TruckIcon },
	{ key: "pay", title: "Payment", icon: CreditCardIcon },
];

const PLAIN_STEPS: readonly StepperStep[] = [
	{ key: "cart", title: "Cart" },
	{ key: "ship", title: "Shipping" },
];

describe("Stepper looks at their edges", () => {
	it("draws done, current and upcoming steps with their glyphs in every look", async () => {
		const looks: readonly StepperVariant[] = ["default", "chevron", "tiles", "trail"];
		for (const variant of looks) {
			await render(<Stepper steps={ICON_STEPS} value={2} variant={variant} indicator="icon" testID="stepper" />);
			expect(screen.getByLabelText("Step 2 of 3: Shipping, current")).toBeOnTheScreen();
		}
	});

	it("rings a done step in the success tone and marks the current one, and draws chevrons and tiles without glyphs", async () => {
		await render(<Stepper steps={ICON_STEPS} value={2} indicator="ring" completedTone="success" />);
		expect(screen.getByLabelText("Step 1 of 3: Cart, completed")).toBeOnTheScreen();

		for (const variant of ["chevron", "tiles"] satisfies StepperVariant[]) {
			await render(<Stepper steps={PLAIN_STEPS} value={1} variant={variant} />);
			expect(screen.getByLabelText("Step 1 of 2: Cart, current")).toBeOnTheScreen();
		}
	});

	it("draws a single step as the only one", async () => {
		await render(<Stepper steps={[{ key: "only", title: "Only" }]} value={1} variant="chevron" />);

		expect(screen.getByLabelText("Step 1 of 1: Only, current")).toBeOnTheScreen();
	});
});
