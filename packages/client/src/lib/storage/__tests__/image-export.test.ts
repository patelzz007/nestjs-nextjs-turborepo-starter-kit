// @vitest-environment jsdom
// Exporting a crop: jsdom has no canvas, so each canvas gets a recording 2D context and a scripted encoder —
// these tests read what was drawn where, which formats were asked for, and the file that came out.
import { FILE_CATEGORY_POLICIES, type ImageRules } from "@workspace/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { exportPreparedImage, ImagePreparationError, readUprightImage } from "../image-preparation";

function rewardImageRules(): ImageRules {
	const rules = FILE_CATEGORY_POLICIES.REWARD_IMAGE.imageRules;
	if (rules === undefined) {
		throw new Error("REWARD_IMAGE must declare image rules");
	}
	return rules;
}

/** Width of the small canvas the blurred backdrop is drawn through. */
const BACKDROP_WIDTH = 32;

/** One `drawImage` call, with the width of the canvas it drew on. */
interface DrawCall {
	readonly canvasWidth: number;
	readonly args: readonly (number | object)[];
}

class RecordingContext {
	public imageSmoothingEnabled = false;
	public imageSmoothingQuality = "low";

	public constructor(
		private readonly _canvasWidth: number,
		private readonly _draws: DrawCall[],
	) {}

	public drawImage(...args: (number | object)[]): void {
		this._draws.push({ canvasWidth: this._canvasWidth, args });
	}
}

interface CanvasScript {
	/** The type of each encoded blob, in order (`null`: the encoder produced nothing). */
	encodes: (string | null)[];
	/** Whether the export canvas / the backdrop canvas have a 2D context. */
	exportContext: boolean;
	backdropContext: boolean;
}

const script: CanvasScript = { encodes: [], exportContext: true, backdropContext: true };
const draws: DrawCall[] = [];
const encodedAs: string[] = [];
const saved = {
	getContext: Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "getContext"),
	toBlob: Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, "toBlob"),
};

beforeEach((): void => {
	script.encodes = [];
	script.exportContext = true;
	script.backdropContext = true;
	draws.length = 0;
	encodedAs.length = 0;
	Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
		configurable: true,
		value(this: HTMLCanvasElement): RecordingContext | null {
			const isBackdrop = this.width === BACKDROP_WIDTH;
			return (isBackdrop ? script.backdropContext : script.exportContext) ? new RecordingContext(this.width, draws) : null;
		},
	});
	Object.defineProperty(HTMLCanvasElement.prototype, "toBlob", {
		configurable: true,
		value(callback: (blob: Blob | null) => void, mimeType: string): void {
			encodedAs.push(mimeType);
			const type = script.encodes.shift() ?? null;
			callback(type === null ? null : new Blob(["pixels"], { type }));
		},
	});
});

afterEach((): void => {
	for (const [name, descriptor] of Object.entries(saved)) {
		if (descriptor !== undefined) {
			Object.defineProperty(HTMLCanvasElement.prototype, name, descriptor);
		}
	}
	vi.unstubAllGlobals();
});

/** A decoded 4032 × 3024 photo (an `ImageBitmap` is its size and `close`). */
const PHOTO: ImageBitmap = { width: 4_032, height: 3_024, close: (): void => undefined };
const rules = rewardImageRules();

describe("readUprightImage", () => {
	it("decodes the photo with its EXIF orientation applied", async () => {
		const createImageBitmap = vi.fn<(blob: Blob, options: ImageBitmapOptions) => Promise<ImageBitmap>>().mockResolvedValue(PHOTO);
		vi.stubGlobal("createImageBitmap", createImageBitmap);
		const file = new Blob(["jpeg"]);

		await expect(readUprightImage(file)).resolves.toBe(PHOTO);
		expect(createImageBitmap).toHaveBeenCalledWith(file, { imageOrientation: "from-image" });
	});
});

describe("exportPreparedImage", () => {
	it("draws a crop inside the photo at the widest rendition as WebP, named after the photo", async () => {
		script.encodes = ["image/webp"];

		const file = await exportPreparedImage(PHOTO, { x: 0, y: 0, width: 4_032, height: 2_268 }, rules, "IMG_0001.HEIC");

		expect(file.name).toBe("IMG_0001.webp");
		expect(file.type).toBe("image/webp");
		expect(encodedAs).toEqual(["image/webp"]);
		expect(draws.map((draw: DrawCall) => draw.canvasWidth)).toEqual([3_840]);
	});

	it("falls back to JPEG where the browser cannot encode WebP", async () => {
		script.encodes = ["image/png", "image/jpeg"];

		const file = await exportPreparedImage(PHOTO, { x: 0, y: 0, width: 1_920, height: 1_080 }, rules, "photo.jpg");

		expect(encodedAs).toEqual(["image/webp", "image/jpeg"]);
		expect(file.name).toBe("photo.jpg");
	});

	it("draws a blurred copy of the photo behind a crop zoomed out past it", async () => {
		script.encodes = ["image/webp"];

		await exportPreparedImage(PHOTO, { x: -500, y: 0, width: 5_376, height: 3_024 }, rules, "wide.jpg");

		expect(draws.map((draw: DrawCall) => draw.canvasWidth)).toEqual([BACKDROP_WIDTH, 3_840, 3_840]);
	});

	it("skips the backdrop where its canvas has no 2D context", async () => {
		script.encodes = ["image/webp"];
		script.backdropContext = false;

		await exportPreparedImage(PHOTO, { x: -500, y: 0, width: 5_376, height: 3_024 }, rules, "wide.jpg");

		expect(draws.map((draw: DrawCall) => draw.canvasWidth)).toEqual([3_840]);
	});

	it("refuses a crop below the minimum size, in the API's words", async () => {
		await expect(exportPreparedImage(PHOTO, { x: 0, y: 0, width: 640, height: 360 }, rules, "small.jpg")).rejects.toBeInstanceOf(ImagePreparationError);
	});

	it("explains a browser that cannot draw or encode the image", async () => {
		script.exportContext = false;
		await expect(exportPreparedImage(PHOTO, { x: 0, y: 0, width: 1_920, height: 1_080 }, rules, "a.jpg")).rejects.toThrow("This browser cannot prepare images.");

		script.exportContext = true;
		script.encodes = [null, null];
		await expect(exportPreparedImage(PHOTO, { x: 0, y: 0, width: 1_920, height: 1_080 }, rules, "a.jpg")).rejects.toThrow("The image could not be prepared.");
	});
});
