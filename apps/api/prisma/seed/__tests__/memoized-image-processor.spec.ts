import { describe, expect, it } from "vitest";

import { ImageProcessor, type ImageDimensions, type RenderedImage } from "@kit/storage";

import { MemoizedImageProcessor, sharedMemoizedImageProcessor } from "../memoized-image-processor";

/** Counts the real work and can be told to fail the next call. */
class CountingProcessor extends ImageProcessor {
	public inspections = 0;
	public renders = 0;
	public failNext = false;

	public inspect(bytes: Buffer): Promise<ImageDimensions> {
		this.inspections += 1;
		return this.answer({ width: bytes.length, height: 1 });
	}

	public render(bytes: Buffer, width: number, height: number): Promise<RenderedImage> {
		this.renders += 1;
		return this.answer({ bytes, width, height, mimeType: "image/webp" });
	}

	private answer<TValue>(value: TValue): Promise<TValue> {
		if (this.failNext) {
			this.failNext = false;
			return Promise.reject(new Error("decoder failed"));
		}
		return Promise.resolve(value);
	}
}

const PHOTO = Buffer.from("photo-a");
const OTHER_PHOTO = Buffer.from("photo-b");

describe("MemoizedImageProcessor", () => {
	it("renders each photo and size once, sharing the result with concurrent and later callers", async () => {
		const inner = new CountingProcessor();
		const images = new MemoizedImageProcessor(inner);

		const [first, second] = await Promise.all([images.render(PHOTO, 640, 360), images.render(Buffer.from("photo-a"), 640, 360)]);
		await images.render(PHOTO, 640, 360);

		expect(second).toBe(first);
		expect(inner.renders).toBe(1);
	});

	it("renders again for a different size or different bytes", async () => {
		const inner = new CountingProcessor();
		const images = new MemoizedImageProcessor(inner);

		await images.render(PHOTO, 640, 360);
		await images.render(PHOTO, 1280, 720);
		await images.render(OTHER_PHOTO, 640, 360);

		expect(inner.renders).toBe(3);
	});

	it("inspects each distinct photo once", async () => {
		const inner = new CountingProcessor();
		const images = new MemoizedImageProcessor(inner);

		await expect(images.inspect(PHOTO)).resolves.toStrictEqual({ width: PHOTO.length, height: 1 });
		await images.inspect(PHOTO);
		await images.inspect(OTHER_PHOTO);

		expect(inner.inspections).toBe(2);
	});

	it("does not remember a failure: the next caller tries again", async () => {
		const inner = new CountingProcessor();
		const images = new MemoizedImageProcessor(inner);
		inner.failNext = true;

		await expect(images.render(PHOTO, 640, 360)).rejects.toThrow("decoder failed");
		await expect(images.render(PHOTO, 640, 360)).resolves.toMatchObject({ width: 640, height: 360 });

		expect(inner.renders).toBe(2);
	});
});

describe("sharedMemoizedImageProcessor", () => {
	it("makes the real processor once and returns the same memoised instance to every seed step", () => {
		let created = 0;
		const create = (): ImageProcessor => {
			created += 1;
			return new CountingProcessor();
		};

		const first = sharedMemoizedImageProcessor(create);
		const second = sharedMemoizedImageProcessor(create);

		expect(second).toBe(first);
		expect(created).toBe(1);
	});
});
