import { NOTIFICATION_PUSH_CHANNEL_IDS, NotificationCategorySchema } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { androidChannelIdOf } from "../android-channel";

describe("androidChannelIdOf", () => {
	it("posts each notification category on its own channel", () => {
		expect(NotificationCategorySchema.options.map(androidChannelIdOf)).toStrictEqual(
			NotificationCategorySchema.options.map((category) => NOTIFICATION_PUSH_CHANNEL_IDS[category]),
		);
		expect(androidChannelIdOf("OPERATIONS")).toBe("notifications-operations");
	});

	it("leaves a kind the app does not know on FCM's default channel", () => {
		expect(androidChannelIdOf("UNKNOWN")).toBeNull();
	});
});
