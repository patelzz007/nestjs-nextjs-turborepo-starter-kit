import { CODE_THEME_TOGGLE_CLASS } from "@workspace/docs-renderer/code-block/code-theme-toggle";

/**
 * The code blocks' own light / dark theme, independent of the site's. A reader
 * can keep dark code in a light page (or the reverse) with the toggle in any
 * code block's header; it cycles "match the site" → light → dark and applies
 * to every block. The choice is `data-code-theme` on `<html>` (absent = match
 * the site), applied before first paint by the inline bootstrap in
 * the inline bootstrap (`THEME_BOOTSTRAP_SCRIPT` in theme.ts, same storage key) — global.css re-declares the theme
 * tokens inside `.code-block-island` and the `dark:` variant follows it there.
 *
 * The toggle is server-rendered into each block (@workspace/docs-renderer/code-block/code-theme-toggle)
 * and handled here by one delegated listener, so it works before and after the
 * block hydrates, and the button's label is picked by CSS from the attribute
 * (no React state, so hydration never mismatches the stored choice).
 */

export const CODE_THEME_STORAGE_KEY = "docs:code-theme";

export type CodeTheme = "site" | "light" | "dark";

/** What a click switches to. */
const NEXT_CODE_THEME: Readonly<Record<CodeTheme, CodeTheme>> = { site: "light", light: "dark", dark: "site" };

/**
 * The code theme a click switches to (site → light → dark → site).
 *
 * **How to use:** `nextCodeTheme(currentCodeTheme())`.
 * **Where to use:** {@link initCodeTheme}; tests.
 * **Design:** a transition table (data, not branches).
 */
export function nextCodeTheme(theme: CodeTheme): CodeTheme {
	return NEXT_CODE_THEME[theme];
}

/**
 * The code theme the page shows now (`site` when it follows the site theme).
 *
 * **How to use:** `currentCodeTheme()`.
 * **Where to use:** the toggle.
 * **Design:** reads the one `data-code-theme` attribute, the single source of truth.
 */
export function currentCodeTheme(): CodeTheme {
	const value = document.documentElement.dataset.codeTheme;
	return value === "light" || value === "dark" ? value : "site";
}

/**
 * Shows the code blocks in `theme` (`site` removes the override).
 *
 * **How to use:** `applyCodeTheme("dark")`.
 * **Where to use:** the toggle.
 * **Design:** CSS does the restyling; this only sets the attribute.
 */
export function applyCodeTheme(theme: CodeTheme): void {
	if (theme === "site") {
		delete document.documentElement.dataset.codeTheme;
	} else {
		document.documentElement.dataset.codeTheme = theme;
	}
}

/**
 * Remembers the reader's code theme (`site` forgets it).
 *
 * **Design:** storage failures are tolerated (private mode).
 */
function storeCodeTheme(theme: CodeTheme): void {
	try {
		if (theme === "site") {
			window.localStorage.removeItem(CODE_THEME_STORAGE_KEY);
		} else {
			window.localStorage.setItem(CODE_THEME_STORAGE_KEY, theme);
		}
	} catch {
		// Storage can be unavailable (private mode); the choice then lasts for this page only.
	}
}

/**
 * Handles every code-theme toggle on the page with one delegated listener. Returns the unsubscribe.
 *
 * **How to use:** `const stop = initCodeTheme()` once per page.
 * **Where to use:** the root layout's effect.
 * **Design:** event delegation, so toggles added later (islands, navigation) work without wiring.
 */
export function initCodeTheme(): () => void {
	const onClick = (event: MouseEvent): void => {
		if (!(event.target instanceof Element) || event.target.closest(`.${CODE_THEME_TOGGLE_CLASS}`) === null) {
			return;
		}
		const next = nextCodeTheme(currentCodeTheme());
		storeCodeTheme(next);
		applyCodeTheme(next);
	};
	document.addEventListener("click", onClick);
	return (): void => {
		document.removeEventListener("click", onClick);
	};
}
