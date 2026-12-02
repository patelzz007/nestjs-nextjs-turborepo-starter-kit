import { renderHook } from "@testing-library/react-native";
import type { Notification } from "expo-notifications";

import { currentNotificationHandler } from "../../../../test/expo-notifications-fake";
import type { ForegroundPicture, PictureNotificationNativeModule } from "../foreground-picture";
import { useForegroundPictures } from "../foreground-picture";

/** The native module this phone has: ours, or none (Expo Go, iOS). */
let mockModule: PictureNotificationNativeModule | null = null;

jest.mock("expo", (): { readonly requireOptionalNativeModule: () => PictureNotificationNativeModule | null } => ({
	...jest.requireActual<object>("expo"),
	requireOptionalNativeModule: (): PictureNotificationNativeModule | null => mockModule,
}));

/** How the app builds a link to one of its screens. */
type CreateUrl = (path: string, options: { readonly queryParams: Readonly<Record<string, string>> }) => string;

// The app's link scheme comes from app.config.ts, which Jest does not load: links are built on a fixed one.
jest.mock("expo-linking", (): { readonly createURL: CreateUrl } => ({
	...jest.requireActual<object>("expo-linking"),
	createURL: (path: string, options: { readonly queryParams: Readonly<Record<string, string>> }): string =>
		`starter://${path}?${new URLSearchParams(options.queryParams).toString()}`,
}));

const DELIVERY_ID = "0193f2c4-0000-7000-8000-0000000000f1";

/** A push that arrives with the app open, with a picture and no body. */
const PICTURE_NOTIFICATION: Notification = {
	date: 0,
	request: {
		identifier: "push-1",
		content: {
			title: "Fresh",
			subtitle: null,
			body: null,
			data: { deliveryId: DELIVERY_ID, imageUrl: "https://cdn.example.com/cake-1280.webp", category: "ACCOUNT" },
			categoryIdentifier: null,
			sound: null,
			threadIdentifier: null,
		},
		trigger: null,
	},
};

afterEach((): void => {
	mockModule = null;
});

describe("useForegroundPictures", () => {
	it("hands a picture push to our module while mounted, opening the inbox at its delivery, and lets go after", async () => {
		const shown: ForegroundPicture[] = [];
		mockModule = {
			show: (notification: ForegroundPicture): Promise<void> => {
				shown.push(notification);
				return Promise.resolve();
			},
		};
		const { unmount } = await renderHook(useForegroundPictures);

		const behavior = await currentNotificationHandler()?.handleNotification(PICTURE_NOTIFICATION);

		expect(behavior).toMatchObject({ shouldShowBanner: false });
		const [picture] = shown;
		expect(shown).toHaveLength(1);
		expect(picture?.id).toBe(DELIVERY_ID);
		expect(picture?.body).toBe("");
		expect(picture?.openUrl).toContain(`delivery=${DELIVERY_ID}`);
		await unmount();
		expect(currentNotificationHandler()).toBeNull();
	});

	it("leaves pushes to Expo on a phone without our module", async () => {
		await renderHook(useForegroundPictures);
		expect(currentNotificationHandler()).toBeNull();
	});
});
