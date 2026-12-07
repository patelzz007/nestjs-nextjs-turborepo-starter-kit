import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

/** Where generated files live. The engine reads and writes only through this, so it is tested without a disk. */
export interface ContentStore {
	/** The file's text, or null when it does not exist. */
	read(file: string): Promise<string | null>;
	write(file: string, content: string | Uint8Array): Promise<void>;
	remove(file: string): Promise<void>;
	/** The files directly inside a folder, as repository paths; empty when the folder does not exist. */
	list(folder: string): Promise<readonly string[]>;
}

/**
 * A path that would leave the repository: a workspace-level problem, so the batch stops.
 *
 * **How to use:** thrown by {@link FileContentStore}; never caught per document.
 * **Where to use:** the sync engine's error handling.
 * **Design:** security — a named error for a path-traversal attempt.
 */
export class UnsafePathError extends Error {
	/**
	 * @param file the refused path, as the caller gave it
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message names the path, never file contents.
	 */
	public constructor(file: string) {
		super(`Refused a path outside the repository: ${file}`);
		this.name = "UnsafePathError";
	}
}

/** Node's error for a file or folder that does not exist. */
const MissingFileErrorSchema = z.object({ code: z.literal("ENOENT") });

/**
 * The repository on disk. Every path is resolved and checked, whatever the caller already validated.
 *
 * **How to use:** `new FileContentStore(repoRoot)` passed to `runSync`.
 * **Where to use:** the CLIs; tests use an in-memory {@link ContentStore}.
 * **Design:** Adapter behind the `ContentStore` port (DIP); defence in depth on every path.
 */
export class FileContentStore implements ContentStore {
	private readonly _root: string;

	/**
	 * @param root the repository root (made absolute)
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** constructor injection of the only setting.
	 */
	public constructor(root: string) {
		this._root = path.resolve(root);
	}

	/**
	 * The file's text, or `null` when it does not exist.
	 *
	 * **How to use:** `await store.read("docs/technical/database.md")`.
	 * **Where to use:** the sync engine.
	 * **Design:** port method (LSP with the in-memory store); only "missing" maps to `null`.
	 */
	public async read(file: string): Promise<string | null> {
		try {
			return await readFile(this.resolve(file), "utf8");
		} catch (error) {
			if (MissingFileErrorSchema.safeParse(error).success) {
				return null;
			}
			throw error;
		}
	}

	/**
	 * Writes a file, creating its folders.
	 *
	 * **How to use:** `await store.write(file, markdown)`.
	 * **Where to use:** the sync engine.
	 * **Design:** port method; the path is checked first.
	 */
	public async write(file: string, content: string | Uint8Array): Promise<void> {
		const target = this.resolve(file);
		await mkdir(path.dirname(target), { recursive: true });
		await writeFile(target, content);
	}

	/**
	 * Removes a file (no error when it is already gone).
	 *
	 * **How to use:** `await store.remove(file)`.
	 * **Where to use:** the sync engine, for pages deleted at the source.
	 * **Design:** port method; idempotent.
	 */
	public async remove(file: string): Promise<void> {
		await rm(this.resolve(file), { force: true });
	}

	/**
	 * The files directly inside a folder, as sorted repository paths; empty when the folder does not exist.
	 *
	 * **How to use:** `await store.list("docs/technical")`.
	 * **Where to use:** the sync engine, to find files the source no longer has.
	 * **Design:** port method; sorted so runs are deterministic.
	 */
	public async list(folder: string): Promise<readonly string[]> {
		try {
			const names = await readdir(this.resolve(folder));
			return names.map((name) => `${folder}/${name}`).sort();
		} catch (error) {
			if (MissingFileErrorSchema.safeParse(error).success) {
				return [];
			}
			throw error;
		}
	}

	/**
	 * The absolute path of a repository file; throws {@link UnsafePathError} for anything outside the root.
	 *
	 * **Design:** security — the single path gate every method goes through.
	 */
	private resolve(file: string): string {
		const target = path.resolve(this._root, file);
		if (!target.startsWith(`${this._root}${path.sep}`)) {
			throw new UnsafePathError(file);
		}
		return target;
	}
}
