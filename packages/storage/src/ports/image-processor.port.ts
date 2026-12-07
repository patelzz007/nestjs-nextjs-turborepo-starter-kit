/** An image's size as it is displayed (orientation metadata already applied). */
export interface ImageDimensions {
	readonly width: number;
	readonly height: number;
}

/** One rendition: WebP bytes at exactly the requested size. */
export interface RenderedImage {
	readonly bytes: Buffer;
	readonly width: number;
	readonly height: number;
	readonly mimeType: "image/webp";
}

/**
 * The bytes are not an image the processor can decode (corrupt, truncated, or beyond the pixel limit).
 *
 * **How to use:** `catch (error) { if (error instanceof UnreadableImageError) reject the upload }`.
 * **Where to use:** thrown by every `ImageProcessor` adapter; caught by the upload pipeline.
 * **Design:** named error type at the port boundary (adapters translate their library's errors into it).
 */
export class UnreadableImageError extends Error {
	/**
	 * `options.cause`: the decoder's own error, kept for logs.
	 *
	 * **How to use:** `throw new UnreadableImageError({ cause: error })`.
	 * **Where to use:** an image-processor adapter's catch block.
	 * **Design:** plain `Error` subclass with a cause (Liskov-safe).
	 */
	public constructor(options?: ErrorOptions) {
		super("The image could not be read", options);
		this.name = "UnreadableImageError";
	}
}

/**
 * Reads and renders raster images for the upload pipeline. Behind a port, like
 * object storage and the malware scanner, so the image library is an adapter
 * detail (today: sharp / libvips) and tests can use a fake.
 *
 * **How to use:** inject `ImageProcessor`; bind `SharpImageProcessor` (or a fake in tests).
 * **Where to use:** the image upload / rendition pipeline.
 * **Design:** abstract class as a port (also a NestJS injection token: Dependency Inversion).
 */
export abstract class ImageProcessor {
	/**
	 * The displayed size of an image; throws {@link UnreadableImageError}.
	 *
	 * **How to use:** `const { width, height } = await images.inspect(bytes)`.
	 * **Where to use:** validating an uploaded image before storing it.
	 * **Design:** abstract port operation.
	 */
	public abstract inspect(bytes: Buffer): Promise<ImageDimensions>;

	/**
	 * Renders the image upright (orientation applied, metadata stripped), scaled
	 * and centre-cropped to exactly `width` × `height`; throws {@link UnreadableImageError}.
	 *
	 * **How to use:** `const thumbnail = await images.render(bytes, 256, 256)`.
	 * **Where to use:** producing an image's renditions.
	 * **Design:** abstract port operation.
	 */
	public abstract render(bytes: Buffer, width: number, height: number): Promise<RenderedImage>;
}
