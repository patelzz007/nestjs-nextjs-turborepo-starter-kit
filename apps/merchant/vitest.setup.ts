// ============================================
// apps/merchant/vitest.setup.ts
// Runs before every vitest test file (mirrors apps/admin/vitest.setup.ts).
// ============================================

import { installDesktopMatchMedia } from "@workspace/ui/testing/desktop-match-media";

// React 19 reads this global to decide whether `act()` may run; jsdom tests use
// @testing-library/react, which requires it.
declare global {
	var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// jsdom has no `matchMedia` that knows the desktop breakpoint: install the kit's shared stub (desktop
// matches, everything else does not), as web and admin do. Tests that need other behavior override it.
installDesktopMatchMedia();

export {};
