// @vitest-environment jsdom
// In production the guard closes the Redux DevTools hooks on window, so an installed extension cannot read the app's
// state; in development it leaves them alone, and a window whose hooks are already locked is left as it is.
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReduxDevToolsGuard } from "../redux-devtools-guard";

const EXTENSION = "__REDUX_DEVTOOLS_EXTENSION__";
const COMPOSE = "__REDUX_DEVTOOLS_EXTENSION_COMPOSE__";

afterEach((): void => {
	cleanup();
	vi.unstubAllEnvs();
});

describe("ReduxDevToolsGuard", () => {
	it("leaves the DevTools hooks alone in development", () => {
		vi.stubEnv("NODE_ENV", "development");

		const { container } = render(<ReduxDevToolsGuard />);

		expect(container.childElementCount).toBe(0);
		expect(Object.getOwnPropertyDescriptor(window, EXTENSION)).toBeUndefined();
	});

	it("locks both hooks in production, so whatever an extension writes reads back as nothing", () => {
		vi.stubEnv("NODE_ENV", "production");

		render(<ReduxDevToolsGuard />);
		Reflect.set(window, EXTENSION, "spy");
		Reflect.set(window, COMPOSE, "spy");

		expect(Reflect.get(window, EXTENSION)).toBeUndefined();
		expect(Reflect.get(window, COMPOSE)).toBeUndefined();
		expect(Object.getOwnPropertyDescriptor(window, EXTENSION)?.configurable).toBe(false);
	});

	it("does not throw when the hooks are already locked", () => {
		vi.stubEnv("NODE_ENV", "production");

		expect((): void => {
			render(<ReduxDevToolsGuard />);
		}).not.toThrow();
		expect(Reflect.get(window, EXTENSION)).toBeUndefined();
	});
});
