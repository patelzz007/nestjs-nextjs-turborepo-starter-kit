import { describe, expect, it } from "vitest";

import type { ChangeSummary } from "../change-summary.ts";
import { INITIAL_DASHBOARD, type DashboardState, type ViewId } from "../dashboard.ts";
import { BOARD_GAP, buildPanel, packageColumn, SPLIT_MIN_WIDTH, type LogLine, type Panel } from "../panels.ts";
import { applyLine, finishCheck, startCheck, waitingCheck, type CheckProgress } from "../progress.ts";
import type { RunHistory } from "../run-history.ts";
import type { Tint } from "../text.ts";

const PLAIN: Tint = { title: String, active: String, pass: String, fail: String, warn: String, quiet: String };
const NO_CHANGES: ChangeSummary = { headline: "", commits: [], files: [] };

function feed(task: string | undefined, lines: readonly string[]): CheckProgress {
	return lines.reduce((current, line) => applyLine(current, line, 2000), startCheck(waitingCheck("test", "Unit tests", task), 1000));
}

function check(lines: readonly string[]): CheckProgress {
	return feed("test", lines);
}

function panel(
	view: ViewId,
	checks: readonly CheckProgress[],
	options: { log?: readonly LogLine[]; changes?: ChangeSummary; state?: Partial<DashboardState>; width?: number; tint?: Tint; history?: RunHistory } = {},
): Panel {
	return buildPanel(
		{ ...INITIAL_DASHBOARD, view, ...options.state },
		{ checks, log: options.log ?? [], changes: options.changes ?? NO_CHANGES },
		{ width: options.width ?? 100, tint: options.tint ?? PLAIN, nowMs: 3000, spinner: "⠋", history: options.history },
	);
}

/** Each colour wraps its text in a tag, so a test can see which one was used. */
const TAGGED: Tint = {
	title: (text) => `<title>${text}`,
	active: (text) => `<active>${text}`,
	pass: (text) => `<pass>${text}`,
	fail: (text) => `<fail>${text}`,
	warn: (text) => `<warn>${text}`,
	quiet: (text) => `<quiet>${text}`,
};

function rows(target: Panel): string {
	return Array.from({ length: target.length }, (_, index) => target.row(index)).join("\n");
}

describe("live", () => {
	it("lists finished test files with their package, count and time", () => {
		const text = rows(
			panel("live", [
				check([
					"@workspace/api:test:  ✓ src/a.spec.ts (4 tests) 11ms",
					"@workspace/ui:test:  ✓ src/b.test.tsx (2 tests) 2.5s",
					"@workspace/ui:test:  ❯ src/c.test.tsx (2 tests | 1 failed) 8ms",
				]),
			]),
		);

		expect(text).toMatch(/✓ api\s+src\/a\.spec\.ts\s+4 tests\s+11ms/u);
		expect(text).toMatch(/2 tests\s+2\.5s/u);
		expect(text).toMatch(/✗ ui\s+src\/c\.test\.tsx/u);
	});

	it("sizes the package column to the longest name, always with a gap before the path", () => {
		const text = rows(
			panel("live", [check(["@workspace/analytics-consumer:test:  ✓ src/logger.spec.ts (3 tests) 4ms", "@workspace/api:test:  ✓ src/a.spec.ts (4 tests) 11ms"])]),
		);

		expect(text).toContain("✓ analytics-consumer  src/logger.spec.ts");
		expect(text).toContain("✓ api                 src/a.spec.ts");
	});

	it("cuts a very long package name short, and keeps the gap", () => {
		const text = rows(panel("live", [check(["@workspace/a-package-name-much-longer-than-the-column:test:  ✓ src/a.spec.ts (4 tests) 11ms"])]));

		expect(text).toContain("a-package-name-much-lon…  src/a.spec.ts");
	});

	it("gives a narrow terminal just the path", () => {
		const text = rows(panel("live", [check(["@workspace/api:test:  ✓ src/a.spec.ts (4 tests) 11ms"])], { width: 40 }));

		expect(text).toContain("src/a.spec.ts");
		expect(text).not.toContain("api");
	});

	it("shows Jest files, which often have no time", () => {
		expect(rows(panel("live", [check(["@workspace/mobile:test: PASS src/a.test.tsx"])]))).toContain("src/a.test.tsx");
	});

	it("shows lint-staged's steps as they go", () => {
		const text = rows(panel("live", [feed(undefined, ["⋯ Preparing…", "✔ Prepared", "✖ Broke", "↓ Skipped"])]));

		expect(text).toContain("⠋ Preparing…");
		expect(text).toContain("✓ Prepared");
		expect(text).toContain("✗ Broke");
		expect(text).toContain("↓ Skipped");
	});

	it("falls back to the raw output, and keeps the last check's files when it's all over", () => {
		const log: readonly LogLine[] = [
			{ workspace: "@workspace/ui", text: "Checking formatting..." },
			{ workspace: undefined, text: "  " },
		];
		const done = finishCheck(check(["@workspace/api:test:  ✓ src/a.spec.ts (4 tests) 11ms"]), true, 2000);

		expect(panel("live", [check([])], { log }).length).toBe(1);
		expect(rows(panel("live", [check([])], { log }))).toContain("Checking formatting...");
		expect(rows(panel("live", [done]))).toContain("src/a.spec.ts");
		expect(panel("live", [waitingCheck("a", "A", undefined)]).empty).toBe("Starting…");
	});
});

describe("live, beside the package board", () => {
	const WIDE = SPLIT_MIN_WIDTH;
	const BOARD_HEIGHT = 30;
	const SCOPE = "   • Packages in scope: @workspace/api, @workspace/admin, @workspace/shared, @workspace/tooling, @workspace/web";
	const HISTORY: RunHistory = { totalMs: 1, checks: {}, packageFiles: { test: { "@workspace/api": 4, "@workspace/admin": 10 } } };
	const unitTests = check([
		SCOPE,
		"@workspace/tooling:test:  ✓ src/t.test.ts (2 tests) 12.5s",
		"@workspace/tooling:test:  Test Files  1 passed (1)",
		"@workspace/tooling:test: Statements   : 100% ( 10/10 )",
		"@workspace/tooling:test: Branches     : 50% ( 1/2 )",
		"@workspace/tooling:test: Functions    : 96% ( 24/25 )",
		"@workspace/shared:test: cache hit, replaying logs 1a2b",
		"@workspace/api:test:  ✓ src/a.spec.ts (4 tests) 11ms",
		"@workspace/api:test:  ✓ src/b.spec.ts (1 test) 9ms",
		"@workspace/admin:test:  ❯ src/c.test.tsx (2 tests | 1 failed) 8ms",
	]);

	function board(target: Panel, height = BOARD_HEIGHT): readonly string[] {
		return target.side?.rows(height) ?? [];
	}

	it("sits beside the stream from its width on, the stream narrowed to make room", () => {
		const wide = panel("live", [unitTests], { width: WIDE });
		const boardWidth = wide.side?.width ?? 0;

		expect(panel("live", [unitTests], { width: WIDE - 1 }).side).toBeUndefined();
		expect(boardWidth).toBeGreaterThan(0);
		expect(wide.row(0)).toHaveLength(WIDE - BOARD_GAP - boardWidth);
		expect(board(wide).filter((row) => row.length > boardWidth)).toStrictEqual([]);
	});

	it("counts the packages, names the columns, and adds every package up", () => {
		const wide = panel("live", [unitTests], { width: WIDE });
		const [title, columns, total, rule] = board(wide);

		expect(title).toBe("Packages  2/5 done · 1 running · 1 failed");
		expect(columns).toMatch(/files\s+S\s+B\s+F\s+L\s+time$/u);
		expect(total).toMatch(/^ {2}all\s+▰▰▰▱▱▱▱▱\s+4\s+100%\s+50\.0%\s+96\.0%\s+2\.0s$/u);
		expect(rule).toBe("─".repeat(wide.side?.width ?? 0));
	});

	it("puts failures first, then what runs, what is done, and what waits, each with its files, coverage and time", () => {
		const packages = board(panel("live", [unitTests], { width: WIDE }), 9).slice(4);

		expect(packages).toStrictEqual([
			expect.stringMatching(/^✗ admin\s+▱▱▱▱▱▱▱▱\s+1\s+0\.0s$/u),
			expect.stringMatching(/^⠋ api\s+▱▱▱▱▱▱▱▱\s+2\s+0\.0s$/u),
			expect.stringMatching(/^✓ shared\s+▰▰▰▰▰▰▰▰\s+cached\s*$/u),
			expect.stringMatching(/^✓ tooling\s+▰▰▰▰▰▰▰▰\s+1\s+100%\s+50\.0%\s+96\.0%\s+0\.0s$/u),
			expect.stringMatching(/^○ web\s+▱▱▱▱▱▱▱▱\s+waiting\s*$/u),
		]);
	});

	it("fills a package's bar against its files in the last good run, never to the end before it has finished", () => {
		const packages = board(panel("live", [unitTests], { width: WIDE, history: HISTORY }), 9).slice(4);
		const allFiles = check([SCOPE, ...["a", "b", "c", "d"].map((name) => `@workspace/api:test:  ✓ src/${name}.spec.ts (1 test) 1ms`)]);

		expect(packages.at(0)).toMatch(/^✗ admin\s+▰▱▱▱▱▱▱▱\s+1\s/u);
		expect(packages.at(1)).toMatch(/^⠋ api\s+▰▰▰▰▱▱▱▱\s+2\/4\s/u);
		expect(board(panel("live", [allFiles], { width: WIDE, history: HISTORY })).at(4)).toMatch(/^⠋ api\s+▰▰▰▰▰▰▱▱\s+4\/4\s/u);
	});

	it("colours each bar by where its package is, and each metric by its level", () => {
		const packages = board(panel("live", [unitTests], { width: WIDE, tint: TAGGED, history: HISTORY }), 9).slice(4);

		expect(packages.at(0)).toContain("<fail>▰▱▱▱▱▱▱▱");
		expect(packages.at(1)).toContain("<active>▰▰▰▰▱▱▱▱");
		expect(packages.at(2)).toContain("<quiet>▰▰▰▰▰▰▰▰");
		expect(packages.at(3)).toContain("<pass>▰▰▰▰▰▰▰▰");
		expect(packages.at(3)).toContain("<pass>  100%<fail> 50.0%<warn> 96.0%");
		expect(packages.at(4)).toContain("<quiet>▱▱▱▱▱▱▱▱");
	});

	it("says how many more packages there are when they don't all fit, and lists the slowest files with room to spare", () => {
		const short = board(panel("live", [unitTests], { width: WIDE }), 7);
		const tall = board(panel("live", [unitTests], { width: WIDE }));

		expect(short).toHaveLength(7);
		expect(short.at(-1)).toBe("+ 3 more · 2 Packages lists them all");
		expect(tall.slice(9, 13)).toStrictEqual([
			"",
			"Slowest so far",
			expect.stringMatching(/^\s+12\.5s\s+tooling\s+src\/t\.test\.ts$/u),
			expect.stringMatching(/11ms\s+api\s+src\/a\.spec\.ts$/u),
		]);
		// The footer needs a row for a file besides its blank row and title.
		expect(board(panel("live", [unitTests], { width: WIDE }), 12)).toHaveLength(12);
		expect(board(panel("live", [unitTests], { width: WIDE }), 11)).toHaveLength(9);
	});

	it("marks a finished check's packages done, and keeps its own time", () => {
		const lint = finishCheck(feed("lint", ["   • Packages in scope: @workspace/api, @workspace/web", "@workspace/api:lint: Checking formatting..."]), true, 4000);
		const [, , total, , api, web] = board(panel("live", [lint], { width: WIDE }));

		expect(total).toMatch(/all\s+▰▰▰▰▱▱▱▱\s+0\s+3\.0s$/u);
		expect(api).toMatch(/^✓ api\s+▰▰▰▰▰▰▰▰\s+passed\s+0\.0s$/u);
		expect(web).toMatch(/^○ web\s+▱▱▱▱▱▱▱▱\s+not run\s*$/u);
	});

	it("is left out before any check has packages", () => {
		expect(panel("live", [feed(undefined, ["⋯ Preparing…"])], { width: WIDE }).side).toBeUndefined();
		expect(panel("live", [waitingCheck("a", "A", "test")], { width: WIDE }).side).toBeUndefined();
	});

	it("shows only on the live view", () => {
		expect(panel("packages", [unitTests], { width: WIDE }).side).toBeUndefined();
	});
});

describe("packages", () => {
	const lines = [
		"   • Packages in scope: @workspace/api, @workspace/cached, @workspace/done, @workspace/failed, @workspace/waiting",
		"@workspace/api:test: $ vitest",
		"@workspace/cached:test: cache hit, replaying logs 698b",
		"@workspace/done:test:  ✓ src/a.spec.ts (4 tests) 11ms",
		"@workspace/done:test:   Test Files  1 passed (1)",
		"@workspace/failed:test:  FAIL  src/b.spec.ts > one",
	];

	it("says where each package has got to while the check runs", () => {
		const text = rows(panel("packages", [check(lines)]));

		expect(text).toMatch(/⠋ api\s+running/u);
		expect(text).toMatch(/✓ cached\s+cached/u);
		expect(text).toMatch(/✓ done\s+passed\s+1 file · 4 tests/u);
		expect(text).toMatch(/✗ failed\s+failed/u);
		expect(text).toMatch(/○ waiting\s+waiting/u);
	});

	it("doesn't call a package passed unless its check did", () => {
		expect(rows(panel("packages", [finishCheck(check(lines), true, 3000)]))).toMatch(/✓ api\s+passed/u);

		const stopped = rows(panel("packages", [finishCheck(check(lines), false, 3000)]));
		expect(stopped).toMatch(/– api\s+stopped/u);
		expect(stopped).toMatch(/○ waiting\s+not run/u);
	});

	it("highlights the selected row and knows its package", () => {
		const target = panel("packages", [check(lines)], { state: { selected: 1 } });

		expect(target.row(1)).toContain("▸");
		expect(target.packageAt(1)).toBe("@workspace/cached");
		expect(target.row(99)).toBe("");
	});

	it("prefers the check that's running, and explains an empty list", () => {
		const lint = finishCheck(feed("lint", ["@workspace/old:lint: x"]), true, 1);

		expect(panel("packages", [lint, check(lines)]).packageAt(0)).toBe("@workspace/api");
		expect(panel("packages", [feed(undefined, [])]).length).toBe(0);
		expect(panel("packages", [feed(undefined, [])]).row(0)).toBe("");
	});
});

describe("list and file panels", () => {
	it("have a blank row past their end, and no package for Enter to open", () => {
		const slowest = panel("slowest", [check(["@workspace/api:test:  ✓ src/quick.spec.ts (1 test) 5ms"])]);
		const changes = panel("changes", []);

		for (const target of [slowest, changes]) {
			expect(target.row(target.length)).toBe("");
			expect(target.packageAt(0)).toBeUndefined();
		}
	});
});

describe("slowest", () => {
	it("puts the slowest first, across checks", () => {
		const text = rows(panel("slowest", [check(["@workspace/api:test:  ✓ src/quick.spec.ts (1 test) 5ms", "@workspace/api:test:  ✓ src/slow.spec.ts (1 test) 2.5s"])]));

		expect(text.indexOf("slow.spec.ts")).toBeLessThan(text.indexOf("quick.spec.ts"));
	});
});

describe("problems", () => {
	it("lists failed tests the moment they print, before the check is over", () => {
		expect(rows(panel("problems", [check(["@workspace/api:test:  FAIL  src/b.spec.ts > one"])]))).toContain("src/b.spec.ts > one");
	});

	it("falls back to the failed file, and adds what the failure printed", () => {
		const failed = finishCheck(check(["@workspace/api:test:  ❯ src/b.spec.ts (2 tests | 1 failed) 5ms"]), false, 3000, ["the error"]);
		const text = rows(panel("problems", [failed]));

		expect(text).toContain("✗ Unit tests");
		expect(text).toContain("src/b.spec.ts");
		expect(text).toContain("the error");
	});

	it("still lists a failed check with no details", () => {
		expect(rows(panel("problems", [finishCheck(check([]), false, 3000)]))).toContain("✗ Unit tests");
	});

	it("says when there are none", () => {
		expect(panel("problems", [check([])]).empty).toBe("No problems so far.");
	});
});

describe("log", () => {
	const log: readonly LogLine[] = [
		{ workspace: "@workspace/api", text: "api line" },
		{ workspace: "@workspace/ui", text: "ui line" },
		{ workspace: undefined, text: "turbo line" },
	];

	it("shows every line with its package", () => {
		expect(panel("log", [], { log }).length).toBe(3);
		expect(rows(panel("log", [], { log }))).toMatch(/api\s+api line/u);
	});

	it("keeps a gap after the longest package name", () => {
		const long: readonly LogLine[] = [{ workspace: "@workspace/analytics-consumer", text: "consumer line" }];

		expect(rows(panel("log", [], { log: long }))).toContain("analytics-consumer  consumer line");
	});

	it("narrows to one package", () => {
		const target = panel("log", [], { log, state: { logFilter: "@workspace/ui" } });

		expect(target.length).toBe(1);
		expect(target.tail).toBe(true);
		expect(target.packageAt(0)).toBeUndefined();
		expect(rows(target)).toContain("ui line");
		expect(target.row(5)).toBe("  ");
	});
});

describe("key list", () => {
	it("covers whichever view is on screen, every key with what it does", () => {
		const text = rows(panel("packages", [check([])], { state: { help: true } }));

		expect(text).toContain("Keys");
		expect(text).toMatch(/↑ ↓ · j k · wheel\s+scroll/u);
		expect(text).toMatch(/\?\s+show or hide this list/u);
		expect(text).toContain("Hold Option (macOS) or Shift to select text");
	});
});

describe("packageColumn", () => {
	it("fits the longest name without its scope, within bounds", () => {
		expect(packageColumn(["@workspace/api", "@workspace/analytics-consumer"])).toBe(18);
		expect(packageColumn([undefined, "@workspace/ui"])).toBe(4);
		expect(packageColumn(["@workspace/a-package-name-much-longer-than-the-column"])).toBe(24);
	});
});

describe("changes", () => {
	it("lists commits, then files with their lines", () => {
		const changes: ChangeSummary = {
			headline: "",
			commits: [{ hash: "abc1234", subject: "Fix the thing" }],
			files: [
				{ path: "src/a.ts", added: 3, removed: 1 },
				{ path: "logo.png", added: undefined, removed: undefined },
				{ path: "src/b.ts", added: undefined, removed: 2 },
			],
		};
		const text = rows(panel("changes", [], { changes }));

		expect(text).toContain("1 commit");
		expect(text).toContain("abc1234  Fix the thing");
		expect(text).toContain("3 files");
		expect(text).toMatch(/\+3\s+−1\s+src\/a\.ts/u);
		expect(text).toMatch(/binary\s+logo\.png/u);
	});

	it("leaves out a part it doesn't have, and says when git gave nothing", () => {
		const onlyFiles = rows(panel("changes", [], { changes: { ...NO_CHANGES, files: [{ path: "src/a.ts", added: 1, removed: 0 }] } }));

		expect(onlyFiles).not.toContain("commit");
		expect(panel("changes", []).length).toBe(0);
		expect(panel("changes", []).empty).toContain("Git couldn't say");
	});
});

/** Two packages with coverage (one complete, one not), one running, one waiting, one finished without any. */
const COVERED = [
	"   • Packages in scope: @workspace/api, @workspace/ui, @workspace/web, @workspace/waiting, @workspace/silent",
	"@workspace/api:test: Statements   : 100% ( 10/10 )",
	"@workspace/api:test: Branches     : 100% ( 4/4 )",
	"@workspace/api:test: Functions    : 100% ( 2/2 )",
	"@workspace/api:test: Lines        : 100% ( 9/9 )",
	"@workspace/ui:test: Statements   : 99% ( 1188/1200 )",
	"@workspace/ui:test: Branches     : 50% ( 1/2 )",
	"@workspace/web:test: $ vitest",
	"@workspace/silent:test:   Test Files  1 passed (1)",
];

describe("coverage", () => {
	it("shows each package's four metrics, what is left of each, the total and what is still needed", () => {
		const text = rows(panel("coverage", [check(COVERED)]));

		expect(text).toContain("Coverage  2 of 5 packages reported · green 100% · yellow ≥ 95% · red below");
		expect(text).toMatch(/Statements\s+Branches\s+Functions\s+Lines/u);
		expect(text).toMatch(/api\s+100%\s+100%\s+100%\s+100%/u);
		expect(text).toMatch(/ui\s+99\.0% 12 left\s+50\.0% 1 left\s+–\s+–/u);
		expect(text).toMatch(/All packages\s+99\.0% 12 left\s+83\.3% 1 left\s+100%\s+100%/u);
		expect(text).toContain("Still needed for 100%  S 12 · B 1 · F 0 · L 0");
	});

	it("says why a package has no coverage yet, while the check runs and after", () => {
		const running = rows(panel("coverage", [check(COVERED)]));
		const finished = rows(panel("coverage", [finishCheck(check(COVERED), true, 3000)]));

		expect(running).toMatch(/web\s+running…/u);
		expect(running).toMatch(/waiting\s+waiting/u);
		expect(running).toMatch(/silent\s+no coverage reported/u);
		expect(finished).toMatch(/waiting\s+not run/u);
		expect(finished).toMatch(/web\s+no coverage reported/u);
	});

	it("colours each figure by how close it is to 100%", () => {
		const text = rows(panel("coverage", [check(COVERED)], { tint: TAGGED }));

		expect(text).toContain("<pass>  100%");
		expect(text).toContain("<warn> 99.0%");
		expect(text).toContain("<fail> 50.0%");
		expect(text).toContain("S <warn>12");
		expect(text).toContain("F <pass>0");
	});

	it("drops the counts left in a narrower terminal, keeping every row inside it", () => {
		const narrow = panel("coverage", [check(COVERED)], { width: 60 });
		const text = rows(narrow);

		expect(text).toMatch(/S\s+B\s+F\s+L/u);
		expect(text).not.toContain("left");
		expect(Array.from({ length: narrow.length }, (_, index) => narrow.row(index)).filter((row) => row.length > 60)).toStrictEqual([]);
	});

	it("shortens names, then the still-needed line, before a row could wrap; and gives way to a note when even that won't fit", () => {
		const tight = rows(panel("coverage", [check(COVERED)], { width: 46, tint: TAGGED }));

		expect(tight).toContain("All pac…");
		expect(tight).toContain("Still needed for 100%  S 12 · B 1 · F 0 ·…");
		expect(rows(panel("coverage", [check(COVERED)], { width: 30 }))).toContain("Coverage: widen the termi…");
	});

	it("explains an empty view before any package reports", () => {
		const empty = panel("coverage", [check(["@workspace/api:test:  ✓ src/a.spec.ts (4 tests) 11ms"])]);

		expect(empty.length).toBe(0);
		expect(empty.empty).toContain("No coverage yet.");
	});

	it("puts each package's weakest metric in the packages view", () => {
		const target = panel("packages", [check(COVERED)], { tint: TAGGED });
		const text = rows(target);

		expect(target.row(0)).toContain("<pass>   100%");
		expect(target.row(1)).toContain("<fail>  50.0%");
		expect(text).not.toContain("NaN");
	});
});

describe("live file rows", () => {
	it("dims a file's folder so its name stands out, and marks a slow file's time", () => {
		const text = rows(
			panel("live", [check(["@workspace/api:test:  ✓ src/deep/slow.spec.ts (1 test) 12.5s", "@workspace/api:test:  ✓ fast.spec.ts (1 test) 11ms"])], { tint: TAGGED }),
		);

		expect(text).toContain("<quiet>src/deep/slow.spec.ts");
		expect(text).toMatch(/<warn>\s+12\.5s/u);
		expect(text).toMatch(/<quiet>fast\.spec\.ts\s+<quiet>\s+1 test<quiet>\s+11ms/u);
	});
});
