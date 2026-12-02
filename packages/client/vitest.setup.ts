// ============================================
// packages/client/vitest.setup.ts
// Runs before every vitest test file.
//
// Vitest runs here without globals, so Testing Library cannot register its own
// after-each cleanup: a component or hook a test rendered stayed mounted, and
// one that polls (use-onboarding-document-status) rendered again after the
// file's jsdom was torn down — "window is not defined", failing the run at
// random. Unmounting after every test closes that for every file at once.
// ============================================

import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";

afterEach((): void => {
	cleanup();
});
