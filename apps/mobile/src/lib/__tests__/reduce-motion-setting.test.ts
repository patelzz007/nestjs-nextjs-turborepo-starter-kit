import { AccessibilityInfo } from "react-native";

import { z } from "zod";

import { isReduceMotionOn } from "../reduce-motion-setting";

/** The Reduce Motion listener the module subscribed with. */
const ReduceMotionListenerSchema = z.tuple([z.literal("reduceMotionChanged"), z.function({ input: [z.boolean()], output: z.void() })]);

describe("isReduceMotionOn", () => {
	it("reports motion on until the OS answers, then what it says, and follows changes", async () => {
		jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(true);
		const subscribe = jest.spyOn(AccessibilityInfo, "addEventListener");

		expect(isReduceMotionOn()).toBe(false);
		await Promise.resolve();
		expect(isReduceMotionOn()).toBe(true);
		expect(subscribe).toHaveBeenCalledWith("reduceMotionChanged", expect.any(Function));
		expect(subscribe).toHaveBeenCalledTimes(1);
	});

	it("keeps motion on when the OS cannot say, then follows the setting as it changes", async () => {
		jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockRejectedValue(new Error("not available"));
		const subscribe = jest.spyOn(AccessibilityInfo, "addEventListener");
		await jest.isolateModulesAsync(async (): Promise<void> => {
			const fresh = await import("../reduce-motion-setting");

			expect(fresh.isReduceMotionOn()).toBe(false);
			await Promise.resolve();
			expect(fresh.isReduceMotionOn()).toBe(false);

			subscribe.mock.calls
				.map((call) => ReduceMotionListenerSchema.parse(call))
				.forEach(([, onChange]): void => {
					onChange(true);
				});
			expect(fresh.isReduceMotionOn()).toBe(true);
		});
	});
});
