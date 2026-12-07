import { describe, expect, it } from "vitest";

import { readAll } from "../../testing/report-files";
import { buildFixtureReport } from "../../__tests__/fixtures/report-fixture";
import { CSV_UTF8_BOM, csvRecord, CsvReportRenderer, escapeCsvField, protectFromFormula } from "../csv-report.renderer";

const CRLF = "\r\n";

async function render(report = buildFixtureReport()): Promise<string> {
	return (await readAll(new CsvReportRenderer().render(report))).toString("utf8");
}

describe("CSV renderer", () => {
	it("produces csv", () => {
		expect(new CsvReportRenderer().format).toBe("csv");
	});

	it("escapes per RFC 4180: quotes a field with a comma, a quote, CR or LF and doubles its quotes", () => {
		expect(escapeCsvField("plain")).toBe("plain");
		expect(escapeCsvField("a,b")).toBe('"a,b"');
		expect(escapeCsvField('say "hi"')).toBe('"say ""hi"""');
		expect(escapeCsvField("two\nlines")).toBe('"two\nlines"');
		expect(escapeCsvField("carriage\rreturn")).toBe('"carriage\rreturn"');
		expect(csvRecord(["a", "b,c"])).toBe(`a,"b,c"${CRLF}`);
	});

	it("neutralises every spreadsheet formula trigger at the start of a text cell (= + - @ TAB CR)", () => {
		for (const hostile of ["=1+1", "+1", "-1", "@SUM(A1)", "\tcmd", "\rcmd"]) {
			expect(protectFromFormula(hostile)).toBe(`'${hostile}`);
		}
		expect(protectFromFormula("Free coffee")).toBe("Free coffee");
		expect(protectFromFormula("a=b")).toBe("a=b");
	});

	it("starts with a UTF-8 BOM and ends every record with CRLF", async () => {
		const csv = await render();

		expect(csv.startsWith(CSV_UTF8_BOM)).toBe(true);
		expect(csv.endsWith(CRLF)).toBe(true);
		expect(csv.replaceAll(CRLF, "").includes("\r")).toBe(false);
	});

	it("writes the metadata, the KPI summary and every table with unit-named headers and locale-free values", async () => {
		const csv = await render();

		expect(csv).toContain(`Subject,"Brew & Bean, ""KL"""${CRLF}`);
		expect(csv).toContain(`Range,2026-09-07 to 2026-09-20 (Asia/Kuala_Lumpur)${CRLF}`);
		expect(csv).toContain(`Interval,Weekly (Monday start)${CRLF}Currency,MYR${CRLF}Generated at,2026-10-05 09:30 UTC${CRLF}`);
		expect(csv).toContain(`Sales (MYR),1234.50,1000.00,234.50,23.5${CRLF}`);
		expect(csv).toContain(`Bills,42,0,42,${CRLF}`);
		expect(csv).toContain(`Conversion rate (%),62.5,70.0,-7.5,-10.7${CRLF}`);
		expect(csv).toContain(`Period start,Partial period,Sales (MYR),Bills,Conversion (%),Reward${CRLF}`);
		expect(csv).toContain(`2026-09-07,no,800.00,30,12.5,"'=HYPERLINK(""http://evil.example"",""click"")"${CRLF}`);
		expect(csv).toContain(`2026-09-14,yes,434.50,12,0.0,"Café, ""latte""\nsecond line"${CRLF}`);
		expect(csv).toContain(`Sales by store${CRLF}Store${CRLF}`);
	});

	it("protects a table title that starts like a formula", async () => {
		const csv = await render(buildFixtureReport({ tables: [{ key: "x", title: "=cmd", columns: [], rows: [] }] }));

		expect(csv).toContain(`'=cmd${CRLF}`);
	});
});
