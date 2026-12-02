// @vitest-environment jsdom
// The crop dialog: it opens for a picked photo, hands the prepared crop on, explains a crop that could not be
// prepared, and skips the photo from its button or by closing. The export itself is image-export.test.ts's.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FILE_CATEGORY_POLICIES, type ImageRules } from "@workspace/shared";
import { UiKitTestProviders } from "@workspace/ui/testing/ui-kit-test-providers";
import { afterEach, describe, expect, it, vi, type Mock } from "vitest";

import { ImageCropDialog, type ImageCropSource } from "../image-crop-dialog";

type ExportPreparedImage = (...args: readonly object[]) => Promise<File>;

const mocks = vi.hoisted((): { readonly exportPreparedImage: Mock<ExportPreparedImage> } => ({ exportPreparedImage: vi.fn<ExportPreparedImage>() }));

vi.mock("../image-preparation", async (importOriginal) => ({
	...(await importOriginal<typeof import("../image-preparation")>()),
	exportPreparedImage: mocks.exportPreparedImage,
}));

function rewardImageRules(): ImageRules {
	const rules = FILE_CATEGORY_POLICIES.REWARD_IMAGE.imageRules;
	if (rules === undefined) {
		throw new Error("REWARD_IMAGE must declare image rules");
	}
	return rules;
}

const SOURCE: ImageCropSource = {
	id: "pick-1",
	file: new File(["jpeg"], "IMG_0001.jpg", { type: "image/jpeg" }),
	image: { width: 4_032, height: 3_024, close: (): void => undefined },
	previewUrl: "blob:photo",
};

function renderDialog(
	source: ImageCropSource | null,
	rules: ImageRules = rewardImageRules(),
): { readonly onCropped: Mock<(file: File) => void>; readonly onSkip: Mock<() => void> } {
	const onCropped = vi.fn<(file: File) => void>();
	const onSkip = vi.fn<() => void>();
	render(
		<UiKitTestProviders>
			<ImageCropDialog
				source={source}
				rules={rules}
				title="Crop the photo"
				description="16:9, zoom out to keep it all."
				confirmLabel="Use photo"
				cancelLabel="Skip this photo"
				onCropped={onCropped}
				onSkip={onSkip}
			/>
		</UiKitTestProviders>,
	);
	return { onCropped, onSkip };
}

afterEach((): void => {
	cleanup();
	vi.clearAllMocks();
});

describe("ImageCropDialog", () => {
	it("stays closed without a photo", () => {
		renderDialog(null);

		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("hands on the prepared crop", async () => {
		const prepared = new File(["webp"], "IMG_0001.webp", { type: "image/webp" });
		mocks.exportPreparedImage.mockResolvedValue(prepared);
		const { onCropped } = renderDialog(SOURCE);

		fireEvent.click(screen.getByRole("button", { name: "Use photo" }));

		await vi.waitFor((): void => {
			expect(onCropped).toHaveBeenCalledWith(prepared);
		});
	});

	it("explains a crop that could not be prepared, and lets the person try again", async () => {
		mocks.exportPreparedImage.mockRejectedValue(new Error("The crop is smaller than 1920 × 1080."));
		renderDialog(SOURCE);

		fireEvent.click(screen.getByRole("button", { name: "Use photo" }));

		expect((await screen.findByRole("alert")).textContent).toBe("The crop is smaller than 1920 × 1080.");
		expect(screen.getByRole<HTMLButtonElement>("button", { name: "Use photo" }).disabled).toBe(false);
	});

	it("skips the photo from its button and by closing the dialog", () => {
		const { onSkip } = renderDialog(SOURCE);

		fireEvent.click(screen.getByRole("button", { name: "Skip this photo" }));
		fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

		expect(onSkip).toHaveBeenCalledTimes(2);
	});

	it("sizes the dialog to a tall frame", () => {
		renderDialog(SOURCE, { ...rewardImageRules(), aspectWidth: 1, aspectHeight: 1 });

		expect(screen.getByRole("dialog").className).toContain("sm:max-w-md");
	});
});
