import { Button } from "@workspace/ui/components/button";
import { Moon, Sun } from "lucide-react";
import type { MouseEvent, ReactElement } from "react";

import { cycleTheme } from "@/browser/theme";

/**
 * Switches theme, revealed from the clicked button.
 *
 * **Design:** a module-level handler, so its identity never changes between renders.
 */
function onToggle(event: MouseEvent<HTMLButtonElement>): void {
	cycleTheme(event.currentTarget);
}

/**
 * Light ⇄ dark. The current theme's icon is picked by CSS from the class on <html>, so the
 * server-rendered button matches whatever theme the bootstrap applied before hydration.
 *
 * **How to use:** `<ThemeToggle />`.
 * **Where to use:** the site header.
 * **Design:** no React state, so server and client render the same button (no hydration mismatch).
 */
export function ThemeToggle(): ReactElement {
	return (
		<Button type="button" variant="ghost" size="icon-sm" title="Theme: light or dark" aria-label="Switch theme" onClick={onToggle}>
			<Sun aria-hidden="true" className="block dark:hidden" />
			<Moon aria-hidden="true" className="hidden dark:block" />
		</Button>
	);
}
