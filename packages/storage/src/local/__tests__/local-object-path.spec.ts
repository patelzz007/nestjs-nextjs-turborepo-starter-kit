import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { assertStrictlyInsideRoot, InvalidLocalObjectPathError, resolveLocalObjectPath } from "../local-object-path";

const ROOT = resolve("/srv/app/.object-storage");

describe("resolveLocalObjectPath", () => {
	it("maps a container and key inside the root", () => {
		expect(resolveLocalObjectPath(ROOT, "local-private-bucket", "kyb/org-1/doc 1.pdf")).toBe(join(ROOT, "local-private-bucket", "kyb", "org-1", "doc 1.pdf"));
	});

	it.each([
		{ label: "parent traversal in the key", container: "local-private-bucket", key: "../../.env" },
		{ label: "traversal hidden mid-key", container: "local-private-bucket", key: "kyb/../../../apps/api/.env" },
		{ label: "a dot segment", container: "local-private-bucket", key: "kyb/./doc.pdf" },
		{ label: "an absolute key", container: "local-private-bucket", key: "/etc/passwd" },
		{ label: "a backslash", container: "local-private-bucket", key: "kyb\\..\\..\\.env" },
		{ label: "a NUL byte", container: "local-private-bucket", key: "kyb/doc.pdf\0.png" },
		{ label: "an empty segment", container: "local-private-bucket", key: "kyb//doc.pdf" },
		{ label: "an empty key", container: "local-private-bucket", key: "" },
		{ label: "an over-long key", container: "local-private-bucket", key: "k".repeat(1_025) },
		{ label: "a parent container", container: "..", key: ".env" },
		{ label: "a container with a slash", container: "local-private-bucket/..", key: ".env" },
		{ label: "an absolute container", container: "/etc", key: "passwd" },
		{ label: "an uppercase container", container: "Local", key: "doc.pdf" },
	])("rejects $label", ({ container, key }: { readonly container: string; readonly key: string }) => {
		expect(() => resolveLocalObjectPath(ROOT, container, key)).toThrow(InvalidLocalObjectPathError);
	});
});

describe("assertStrictlyInsideRoot", () => {
	it("accepts a path strictly inside the root, including below the filesystem root", () => {
		expect(assertStrictlyInsideRoot("/var/storage", "/var/storage/a/b.png")).toBe("/var/storage/a/b.png");
		expect(assertStrictlyInsideRoot("/", "/a.png")).toBe("/a.png");
		expect(resolveLocalObjectPath("/var/storage", "private", "a/b.png")).toBe("/var/storage/private/a/b.png");
	});

	it.each(["/var/storage", "/var/storage-old/a.png", "/etc/passwd"])("refuses %s: the root itself, a look-alike sibling, or outside", (outside: string) => {
		expect(() => assertStrictlyInsideRoot("/var/storage", outside)).toThrow(InvalidLocalObjectPathError);
	});
});
