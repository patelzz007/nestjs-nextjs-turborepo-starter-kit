// The suite runs as iOS, where `../system-picker` resolves to the `.ios` file; the Android and web file is loaded by
// its full name.
import type * as SystemPicker from "../system-picker";

const { showSystemPicker } = jest.requireActual<typeof SystemPicker>("../system-picker.ts");

describe("showSystemPicker (Android and web)", () => {
	it("has no system picker to show, so it says so and picks nothing", () => {
		const onPick = jest.fn();

		expect(showSystemPicker({ title: "Food", options: ["Apple", "Pear"], cancel: "Cancel", disabledIndices: [], onPick })).toBe(false);
		expect(onPick).not.toHaveBeenCalled();
	});
});
