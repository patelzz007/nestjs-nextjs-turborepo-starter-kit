import { COVER_IMAGE_DEFAULT_RATIO } from "@workspace/ui/components/cover-image";
import type { Code, Html, Root } from "mdast";
import { visit } from "unist-util-visit";

import { DocsCarouselPropsSchema, DocsImageResizerPropsSchema, type DocsImage, type MediaIslandPayload } from "../media/props";
import { renderMediaIsland } from "../media/render";
import { parseFenceAttribute } from "./fence-meta";
import { rewriteImageUrl } from "./remark-plugins";

/**
 * ```` ```carousel ```` and ```` ```image-resize ```` fences become the apps' own components
 * from `@workspace/ui` — `ImageCarousel` and `ImageResizer` — rendered at build time and hydrated
 * in the browser (`src/scripts/media-islands.ts`), like the code blocks. The fence body lists the
 * images, one `![alt](url)` per line (repo-relative `images/…` paths work as in prose).
 *
 * ````md
 * ```carousel ratio="16/9"
 * ![The welcome email](images/email/welcome.png)
 * ![The verification email](images/email/verification.png)
 * ```
 *
 * ```image-resize width="480" height="360"
 * ![The welcome email](images/email/welcome.png)
 * ```
 * ````
 *
 * A carousel's `ratio` (width/height, or one number) shapes every slide (default 16/9). A resizable
 * image starts at `width` × `height` CSS pixels and keeps that shape while resized, unless
 * `aspect="free"`. A malformed fence fails the build.
 */

/** The fence languages that mark a media island. */
export const CAROUSEL_FENCE_LANGUAGE = "carousel";
export const IMAGE_RESIZE_FENCE_LANGUAGE = "image-resize";

/** The `aspect` value that lets a resizable image's sides change independently. */
export const FREE_ASPECT = "free";

/**
 * A media fence the build cannot turn into its component.
 *
 * **How to use:** thrown by the parsers below; fix the fence the message names.
 * **Where to use:** the media-embed plugin (it fails the build).
 * **Design:** a named error whose message quotes the fence kind.
 */
export class MediaEmbedSyntaxError extends Error {
	/**
	 * @param fence the fence language (`carousel`, `image-resize`)
	 * @param message what is wrong with it
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message starts with the fence, as the author wrote it.
	 */
	public constructor(fence: string, message: string) {
		super(`\`\`\`${fence} fence: ${message}`);
		this.name = "MediaEmbedSyntaxError";
	}
}

const IMAGE_LINE_PATTERN = /^!\[(?<alt>[^\]]*)\]\((?<url>[^)\s]+)\)$/;
const RATIO_PATTERN = /^(?<width>\d+(?:\.\d+)?)(?:\/(?<height>\d+(?:\.\d+)?))?$/;
const WHOLE_NUMBER_PATTERN = /^\d+$/;

/**
 * The images a fence body lists, one `![alt](url)` per non-blank line; throws {@link MediaEmbedSyntaxError} naming
 * the first line that is not an image.
 *
 * **How to use:** `parseFenceImages("carousel", node.value)`.
 * **Where to use:** the carousel and image-resize payload builders.
 * **Design:** a strict parser (a typo fails the build instead of a broken page).
 */
export function parseFenceImages(fence: string, body: string): DocsImage[] {
	const images: DocsImage[] = [];
	for (const [lineIndex, rawLine] of body.split("\n").entries()) {
		const line = rawLine.trim();
		if (line.length === 0) {
			continue;
		}
		const match = IMAGE_LINE_PATTERN.exec(line);
		const url = match?.groups?.url;
		if (url === undefined) {
			throw new MediaEmbedSyntaxError(fence, `line ${String(lineIndex + 1)} is not an image (\`![alt](url)\`): ${line}`);
		}
		// The alt group always matches (possibly empty) once the url did; `join` reads it as a string.
		images.push({ src: rewriteImageUrl(url), alt: [match?.groups?.alt].join("") });
	}
	return images;
}

/**
 * `16/9` or `1.5` → the width ÷ height it names; throws for anything else (or a zero side).
 *
 * **How to use:** `parseRatio("carousel", 'ratio attribute value')`.
 * **Where to use:** {@link carouselPayload}.
 * **Design:** a strict parser with named groups.
 */
export function parseRatio(fence: string, text: string): number {
	const match = RATIO_PATTERN.exec(text.trim());
	const width = Number(match?.groups?.width);
	const height = Number(match?.groups?.height ?? "1");
	if (match === null || !(width > 0) || !(height > 0)) {
		throw new MediaEmbedSyntaxError(fence, `ratio="${text}" is not a width/height ratio (e.g. "16/9")`);
	}
	return width / height;
}

/**
 * A required whole-pixel side attribute (`width="480"`); throws when missing or not a whole number.
 *
 * **Design:** strict parser shared by both sides (DRY).
 */
function parseSide(fence: string, name: string, meta: string): number {
	const text = parseFenceAttribute(meta, name);
	if (text === null || !WHOLE_NUMBER_PATTERN.test(text)) {
		throw new MediaEmbedSyntaxError(fence, `${name}="…" (whole CSS pixels) is required`);
	}
	return Number(text);
}

/**
 * A ```` ```carousel ```` fence's island: its images and ratio (the cover ratio by default).
 *
 * **How to use:** `renderMediaIsland(carouselPayload(node.value, node.meta ?? ""))`.
 * **Where to use:** {@link remarkMediaEmbeds}; tests.
 * **Design:** parse, then validate with the component's own props schema (rules/28).
 */
export function carouselPayload(body: string, meta: string): MediaIslandPayload {
	const ratio = parseFenceAttribute(meta, "ratio");
	const props = DocsCarouselPropsSchema.parse({
		images: parseFenceImages(CAROUSEL_FENCE_LANGUAGE, body),
		ratio: ratio === null ? COVER_IMAGE_DEFAULT_RATIO : parseRatio(CAROUSEL_FENCE_LANGUAGE, ratio),
	});
	return { kind: "carousel", props };
}

/**
 * An ```` ```image-resize ```` fence's island: exactly one image, its starting size, and a locked ratio unless
 * `aspect="free"`.
 *
 * **How to use:** `renderMediaIsland(imageResizePayload(node.value, node.meta ?? ""))`.
 * **Where to use:** {@link remarkMediaEmbeds}; tests.
 * **Design:** parse, then validate with the component's props schema.
 */
export function imageResizePayload(body: string, meta: string): MediaIslandPayload {
	const [image, ...extra] = parseFenceImages(IMAGE_RESIZE_FENCE_LANGUAGE, body);
	if (image === undefined || extra.length > 0) {
		throw new MediaEmbedSyntaxError(IMAGE_RESIZE_FENCE_LANGUAGE, "takes exactly one image");
	}
	const width = parseSide(IMAGE_RESIZE_FENCE_LANGUAGE, "width", meta);
	const height = parseSide(IMAGE_RESIZE_FENCE_LANGUAGE, "height", meta);
	const props = DocsImageResizerPropsSchema.parse({
		image,
		width,
		height,
		aspectRatio: parseFenceAttribute(meta, "aspect") === FREE_ASPECT ? null : width / height,
	});
	return { kind: "image-resize", props };
}

/**
 * Replaces every media fence with its island (before `rehypeCodeBlock`, so it is never highlighted as code).
 *
 * **How to use:** `.use(remarkMediaEmbeds)`.
 * **Where to use:** the docs markdown pipeline.
 * **Design:** a unified plugin dispatching on the fence language (OCP: a new embed is a new payload builder).
 */
export function remarkMediaEmbeds(): (tree: Root) => void {
	return (tree: Root): void => {
		visit(tree, "code", (node: Code, index, parent) => {
			// Only a media fence is replaced (a code node always has a parent and an index; the types allow neither).
			if (parent === undefined || index === undefined || (node.lang !== CAROUSEL_FENCE_LANGUAGE && node.lang !== IMAGE_RESIZE_FENCE_LANGUAGE)) {
				return;
			}
			const meta = node.meta ?? "";
			const payload: MediaIslandPayload = node.lang === CAROUSEL_FENCE_LANGUAGE ? carouselPayload(node.value, meta) : imageResizePayload(node.value, meta);
			const html: Html = { type: "html", value: renderMediaIsland(payload) };
			parent.children.splice(index, 1, html);
		});
	};
}
