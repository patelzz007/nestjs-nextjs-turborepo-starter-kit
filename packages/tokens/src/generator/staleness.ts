// ============================================
// generator/staleness.ts — are the committed files what the source generates?
// ============================================
// Generated CSS is committed (the apps import it without a build step), so a
// token edit without a regenerate — or a hand edit of the output — must fail
// `pnpm run test`, and therefore CI.

import { GENERATE_COMMAND } from "./common";
import type { GeneratedStylesheet } from "./generate";

const TEXT_ENCODER = new TextEncoder();

/**
 * A generated file's contents as bytes (text is UTF-8 encoded).
 *
 * **Design:** one comparison type for text and binary outputs.
 */
function bytesOf(contents: string | Uint8Array): Uint8Array {
	return contents instanceof Uint8Array ? contents : TEXT_ENCODER.encode(contents);
}

/**
 * Whether two buffers hold the same bytes.
 *
 * **Design:** pure helper.
 */
function haveSameBytes(left: Uint8Array, right: Uint8Array): boolean {
	return left.length === right.length && left.every((byte: number, index: number): boolean => byte === right[index]);
}

/**
 * One line per committed file that is missing or differs from what the source
 * generates now; empty when everything is current. `readCommitted` returns the
 * committed bytes, or `undefined` when the file does not exist.
 *
 * **How to use:** `findStaleStylesheets(generateTokenStylesheets(TOKENS), (name) => readIfExists(name))`.
 * **Where to use:** the tokens package's staleness test (so `pnpm test`, and CI, fail on a stale file).
 * **Design:** pure; the file reader is injected (DIP), and each line says which command fixes it.
 */
export function findStaleStylesheets(expected: readonly GeneratedStylesheet[], readCommitted: (fileName: string) => Uint8Array | undefined): readonly string[] {
	return expected.flatMap(({ fileName, contents }) => {
		const committed = readCommitted(fileName);
		if (committed === undefined) {
			return [`generated/${fileName} is missing. Run \`${GENERATE_COMMAND}\` and commit the result.`];
		}
		if (!haveSameBytes(committed, bytesOf(contents))) {
			return [`generated/${fileName} is out of date with packages/tokens/src (or was edited by hand). Run \`${GENERATE_COMMAND}\` and commit the result.`];
		}
		return [];
	});
}

/**
 * One line per file in `generated/` the generator does not produce (a leftover a consumer could still import).
 *
 * **How to use:** `findUnexpectedGeneratedFiles(expected, readdirSync(generatedFolder))`.
 * **Where to use:** the staleness test.
 * **Design:** pure set difference; each line says how to resolve it.
 */
export function findUnexpectedGeneratedFiles(expected: readonly GeneratedStylesheet[], committedFileNames: readonly string[]): readonly string[] {
	const expectedNames = new Set<string>(expected.map(({ fileName }) => fileName));
	return committedFileNames
		.filter((fileName) => !expectedNames.has(fileName))
		.map((fileName) => `generated/${fileName} is not produced by the generator. Delete it, or add it to the generator, then run \`${GENERATE_COMMAND}\`.`);
}
