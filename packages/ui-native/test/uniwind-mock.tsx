// The Uniwind boundary under Jest (jest.setup.ts mocks "uniwind" with this module). Uniwind compiles
// the stylesheet in Metro, which Jest does not run, so tests render unstyled: classes are not
// resolved, the theme engine is a no-op and CSS variables read as one neutral colour. Suites that
// assert on theme calls or colours override these by spreading this module into their own
// `jest.mock("uniwind", …)` factory.

import type { ComponentType, ReactElement } from "react";

import { isArrayValue } from "@workspace/shared";

/** Neutral colour returned for every CSS variable. */
const NEUTRAL_COLOR = "black";

export const Uniwind = {
	setTheme: (): void => undefined,
	updateInsets: (): void => undefined,
};

/** The resolved theme: light under Jest unless a suite overrides it. */
export function useUniwind(): { readonly theme: "light" | "dark" | "nord"; readonly hasAdaptiveThemes: boolean } {
	return { theme: "light", hasAdaptiveThemes: true };
}

/** One variable reads as the neutral colour; a list of them (Uniwind's array form) as one neutral colour each. */
export function useCSSVariable(name: string): string;
export function useCSSVariable(names: readonly string[]): string[];
export function useCSSVariable(nameOrNames: string | readonly string[]): string | string[] {
	return isArrayValue(nameOrNames) ? nameOrNames.map((): string => NEUTRAL_COLOR) : NEUTRAL_COLOR;
}

/** Passes the wrapped component through: without the stylesheet, `className` has nothing to map to. */
export function withUniwind<TProps extends object>(Component: ComponentType<TProps>): (props: TProps) => ReactElement {
	return function UniwindPassthrough(props: TProps): ReactElement {
		return <Component {...props} />;
	};
}
