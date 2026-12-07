import type { GeneratedFile } from "../generator/render";

/** Reads a committed generated file by its root-relative path; undefined when it does not exist. */
export type CommittedFileReader = (path: string) => string | undefined;

/**
 * The generated files whose committed text differs from what the generator renders now (or that are not
 * committed yet). Empty means prisma/rls is up to date with prisma/security.
 *
 * **How to use:** `expect(findStaleGeneratedFiles(renderAll(), (path) => readIfExists(path))).toEqual([])`.
 * **Where to use:** the product's generated-SQL test and its `--check` mode.
 * **Design:** pure comparison; file access is injected (Dependency Inversion, testable without a disk).
 */
export function findStaleGeneratedFiles(rendered: readonly GeneratedFile[], readCommitted: CommittedFileReader): string[] {
	return rendered.filter((file: GeneratedFile): boolean => readCommitted(file.path) !== file.sql).map((file: GeneratedFile): string => file.path);
}
