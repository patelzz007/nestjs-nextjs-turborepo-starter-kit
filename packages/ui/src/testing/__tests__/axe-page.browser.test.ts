// @vitest-environment node
// The browser suites' accessibility check, run in a real headless Chromium (jsdom has no layout, so it cannot judge
// what axe checks in a browser). It waits until no region is busy before it scans, and reports only the serious and
// critical problems. CI installs Chromium for the unit-test job for this file.
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pageAccessibilityViolations } from "../axe-page";

/** Launching or closing a browser takes seconds on a busy runner (closing alone passed Vitest's 10 s hook default). */
const BROWSER_TEST_TIMEOUT_MS = 60_000;
/** How long the page stays busy before it says it has loaded. */
const BUSY_FOR_MS = 200;

let browser: Browser;
// axe opens a page of its own to finish its run, which needs a context made explicitly (as the browser suites have).
let context: BrowserContext;

beforeAll(async (): Promise<void> => {
	browser = await chromium.launch();
	context = await browser.newContext();
}, BROWSER_TEST_TIMEOUT_MS);

afterAll(async (): Promise<void> => {
	await browser.close();
}, BROWSER_TEST_TIMEOUT_MS);

async function pageWith(html: string): Promise<Page> {
	const page = await context.newPage();
	await page.setContent(html);
	return page;
}

describe("pageAccessibilityViolations", () => {
	it(
		"reports nothing for an accessible page",
		async (): Promise<void> => {
			const page = await pageWith(
				'<!doctype html><html lang="en"><head><title>Rewards</title></head><body><main><h1>Rewards</h1><button type="button">Save</button></main></body></html>',
			);

			await expect(pageAccessibilityViolations(page)).resolves.toStrictEqual([]);
			await page.close();
		},
		BROWSER_TEST_TIMEOUT_MS,
	);

	it(
		"waits for a busy region to finish loading, then reports what is wrong with the loaded page",
		async (): Promise<void> => {
			// Busy at first; once "loaded", it shows a button with no name.
			const page = await pageWith(
				`<!doctype html><html lang="en"><head><title>Rewards</title></head><body><main><h1>Rewards</h1><section aria-busy="true" aria-label="Rewards list"></section></main><script>setTimeout(() => { const section = document.querySelector("section"); section.removeAttribute("aria-busy"); section.innerHTML = '<button type="button"></button>'; }, ${String(BUSY_FOR_MS)});</script></body></html>`,
			);

			const violations = await pageAccessibilityViolations(page);

			expect(violations.map((violation) => violation.rule)).toContain("button-name");
			await page.close();
		},
		BROWSER_TEST_TIMEOUT_MS,
	);
});
