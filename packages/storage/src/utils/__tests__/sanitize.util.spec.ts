import { describe, expect, it } from "vitest";

import { sanitizeFileName } from "../sanitize-file-name.util";
import { sanitizePostgresText } from "../sanitize-postgres-text.util";

const FILE_NAME_MAX = 200;

describe("sanitizeFileName", () => {
	it("drops path segments and replaces unsafe characters", () => {
		expect(sanitizeFileName("../../etc/pass wd(1).pdf")).toBe("pass wd(1).pdf");
		expect(sanitizeFileName("C:\\Users\\me\\report<v2>.pdf")).toBe("report_v2_.pdf");
	});

	it("names an empty result `document` and bounds a long name", () => {
		expect(sanitizeFileName("dir/")).toBe("document");
		expect(sanitizeFileName(`${"a".repeat(300)}.pdf`)).toHaveLength(FILE_NAME_MAX);
	});
});

describe("sanitizePostgresText", () => {
	it("removes NUL bytes, which Postgres text columns reject", () => {
		expect(sanitizePostgresText("a\u0000b\u0000c", 10)).toBe("abc");
	});

	it("cuts the cleaned text to the column length", () => {
		expect(sanitizePostgresText("abcdef", 4)).toBe("abcd");
	});
});
