// ============================================
// prisma/seed/memoized-image-processor.ts — one render per distinct photo per seed run
// ============================================
// The seed stores several files with the SAME bytes: every merchant in the merchant network gets its own copy
// of a reward set's cover (a file belongs to the tenant that uploaded it), and those covers are the photos the
// demo tenants already uploaded. Each copy is checked and rendered exactly as an upload is, and rendering one
// 4K photo into its five WebP renditions is the slowest thing the seed does. The output depends only on the
// bytes and the requested size, so this decorator renders each (photo, size) once per run and hands every
// later copy the same result. Uploads in the API never use it: there each file is rendered on its own.

import { ImageProcessor, type ImageDimensions, type RenderedImage } from "@kit/storage";

import { sha256BytesHex } from "./helpers";

/**
 * An {@link ImageProcessor} that remembers the answers of the one it wraps, keyed by the SHA-256 of the bytes.
 *
 * What: `inspect(bytes)` and `render(bytes, width, height)` return the wrapped processor's promise for the first
 * call with those inputs, and the same promise for every later call (concurrent callers share one render).
 * Why: the development seed rendered the same cover photos again for every merchant that shows them, which
 * pushed the seed past its time budget on CI (2026-12-07: 378 s against 348 s). Owner decision Q-5 says an
 * over-budget seed is fixed by making the seed faster, never by lowering its volume, so the repeated work goes.
 * A failed render is not remembered: the next caller tries again and sees its own error.
 * How to use: `new ImageRenditionService(storage, storage, new MemoizedImageProcessor(new SharpImageProcessor()))`.
 * Where to use: seed code only (`stored-file-seed-writer.ts`), where one process stores the same bytes many times.
 * Principles: Decorator pattern (same port, added behaviour); Liskov substitution (same contract and errors as the
 * wrapped processor); open/closed (the sharp adapter is not changed); dependency inversion (it depends on the
 * `ImageProcessor` port, not on sharp).
 */
export class MemoizedImageProcessor extends ImageProcessor {
	/** In-flight or finished inspections, by content hash. */
	private readonly inspections = new Map<string, Promise<ImageDimensions>>();
	/** In-flight or finished renders, by `<content hash>:<width>x<height>`. */
	private readonly renders = new Map<string, Promise<RenderedImage>>();

	/**
	 * @param inner - The processor that does the real work (sharp in the seed).
	 */
	public constructor(private readonly inner: ImageProcessor) {
		super();
	}

	/**
	 * The displayed size of the image, computed once per distinct `bytes`.
	 *
	 * @param bytes - The encoded image.
	 * @returns The wrapped processor's answer for these bytes.
	 */
	public inspect(bytes: Buffer): Promise<ImageDimensions> {
		return this.remember(this.inspections, sha256BytesHex(bytes), () => this.inner.inspect(bytes));
	}

	/**
	 * The `width` × `height` rendition, rendered once per distinct `bytes` and size.
	 *
	 * @param bytes - The encoded source image.
	 * @param width - The rendition's width in pixels.
	 * @param height - The rendition's height in pixels.
	 * @returns The wrapped processor's rendition for these inputs.
	 */
	public render(bytes: Buffer, width: number, height: number): Promise<RenderedImage> {
		return this.remember(this.renders, `${sha256BytesHex(bytes)}:${String(width)}x${String(height)}`, () => this.inner.render(bytes, width, height));
	}

	/**
	 * Returns the cached promise for `key`, or starts `work` and caches it; a rejected promise is dropped from the
	 * cache so a later caller retries instead of inheriting a stale failure.
	 *
	 * Principle: single responsibility (the caching policy lives in one place for both operations).
	 *
	 * @param cache - The map for this operation.
	 * @param key - What identifies the inputs.
	 * @param work - Starts the real operation.
	 * @returns The shared promise.
	 */
	private remember<TResult>(cache: Map<string, Promise<TResult>>, key: string, work: () => Promise<TResult>): Promise<TResult> {
		const cached = cache.get(key);
		if (cached !== undefined) {
			return cached;
		}
		const started = work();
		cache.set(key, started);
		started.catch((): void => {
			cache.delete(key);
		});
		return started;
	}
}

/** The one instance every seed file writer in this process shares, so copies made by different seed steps reuse renders. */
let sharedProcessor: MemoizedImageProcessor | null = null;

/**
 * The process-wide memoised processor around `create()`'s processor, made on first use.
 *
 * Why: `createSeedFileWriter()` is called by several seed steps (reward images, the merchant network's cover
 * copies, files, kanban…); sharing one cache is what lets the merchant network reuse the demo tenants' renders.
 *
 * @param create - Makes the real processor (called once).
 * @returns The shared memoised processor.
 */
export function sharedMemoizedImageProcessor(create: () => ImageProcessor): MemoizedImageProcessor {
	sharedProcessor ??= new MemoizedImageProcessor(create());
	return sharedProcessor;
}
