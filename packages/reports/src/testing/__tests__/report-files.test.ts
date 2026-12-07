import { Readable } from "node:stream";
import { deflateSync } from "node:zlib";

import { strToU8, zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { pdfTextRuns, readAll, xlsxParts } from "../report-files";

/** One `N 0 obj … endobj` with an optional stream. */
function pdfObject(id: number, dictionary: string, stream?: Buffer): Buffer {
	if (stream === undefined) {
		return Buffer.from(`${String(id)} 0 obj\n${dictionary}\nendobj\n`, "latin1");
	}
	return Buffer.concat([Buffer.from(`${String(id)} 0 obj\n${dictionary}\nstream\n`, "latin1"), stream, Buffer.from("\nendstream\nendobj\n", "latin1")]);
}

/**
 * A hand-made PDF: a page whose (Flate) content shows text in a standard font (`F1`), an embedded font with a
 * `ToUnicode` CMap in both CMap forms (`F2`), a font whose CMap object is missing (`F3`) or has no stream (`F4`), a
 * font resource pointing at no object (`F5`) and a font the page never declared (`F9`); plus a corrupt Flate stream and
 * a page whose content object is not a stream.
 */
function handMadePdf(): Buffer {
	const content = "/F1 10 Tf <48656c6c6f> Tj /F2 10 Tf [<0001> 5 <0002>] TJ <0003> Tj /F3 9 Tf <41> Tj /F4 9 Tf <42> Tj /F9 9 Tf <43> Tj /F2 9 Tf <> Tj";
	const cmap = "beginbfchar\n<0001> <0041>\nendbfchar\n1 beginbfrange\n<0002> <0002> [<0042>]\nendbfrange";
	return Buffer.concat([
		Buffer.from("%PDF-1.3\n", "latin1"),
		pdfObject(1, "<< /Type /Page /Contents 2 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 7 0 R /F4 8 0 R /F5 77 0 R >> >> >>"),
		pdfObject(2, "<< /Filter /FlateDecode >>", deflateSync(Buffer.from(content, "latin1"))),
		pdfObject(3, "<< /Type /Font /BaseFont /Helvetica >>"),
		pdfObject(4, "<< /Type /Font /ToUnicode 5 0 R >>"),
		pdfObject(5, "<< >>", Buffer.from(cmap, "latin1")),
		pdfObject(6, "<< /Filter /FlateDecode >>", Buffer.from("not deflated", "latin1")),
		pdfObject(7, "<< /Type /Font /ToUnicode 99 0 R >>"),
		pdfObject(8, "<< /Type /Font /ToUnicode 3 0 R >>"),
		pdfObject(9, "<< /Type /Page /Contents 3 0 R >>"),
		Buffer.from("%%EOF\n", "latin1"),
	]);
}

describe("readAll", () => {
	it("collects byte and string chunks into one buffer", async () => {
		await expect(readAll(Readable.from(["Caf", Buffer.from("é", "utf8")]))).resolves.toStrictEqual(Buffer.from("Café", "utf8"));
	});

	it("rejects with the stream's error", async () => {
		const failure = new Error("broken");
		const stream = new Readable({ read: (): void => undefined });
		const read = readAll(stream);
		stream.destroy(failure);

		await expect(read).rejects.toBe(failure);
	});
});

describe("pdfTextRuns", () => {
	it("decodes standard-font text as Latin-1, embedded-font text through its CMap (both forms), and unknown codes as U+FFFD", () => {
		expect(pdfTextRuns(handMadePdf())).toStrictEqual(["Hello", "AB", String.fromCodePoint(0xfffd), "A", "B", "C", ""]);
	});
});

describe("xlsxParts", () => {
	it("reads every part of the zip as text, by path", () => {
		const zip = Buffer.from(zipSync({ "xl/workbook.xml": strToU8("<workbook/>") }));

		expect(xlsxParts(zip)).toStrictEqual(new Map([["xl/workbook.xml", "<workbook/>"]]));
	});
});
