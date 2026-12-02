// @vitest-environment jsdom
// The root layout reads the request once on the server (session, nonce, language) and hands each to the provider
// that needs it, and names the tab after the brand. The document shell and the providers are probes; each has its
// own suite.
import { cleanup, render, screen } from "@testing-library/react";
import { BRAND_NAME } from "@workspace/tokens";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

interface Seen {
	language: string | undefined;
	serverSession: string | undefined;
	themeNonce: string | undefined;
}

const seen = vi.hoisted((): Seen => ({ language: undefined, serverSession: undefined, themeNonce: undefined }));

function Passthrough({ children }: { readonly children?: React.ReactNode }): React.JSX.Element {
	return <>{children}</>;
}

const NOTHING = (): null => null;

vi.mock("@workspace/ui/globals.css", () => ({}));
vi.mock("../admin-theme.css", () => ({}));
vi.mock("@workspace/ui/fonts/bricolage-grotesque", () => ({ bricolageGrotesque: { variable: "font-a" } }));
vi.mock("@workspace/ui/fonts/geist-mono", () => ({ geistMono: { variable: "font-b" } }));
vi.mock("@workspace/ui/fonts/geist-sans", () => ({ geistSans: { variable: "font-c" } }));
vi.mock("@workspace/ui/fonts/jetbrains-mono", () => ({ jetBrainsMono: { variable: "font-d" } }));
vi.mock("@/lib/auth-server", () => ({ loadAdminServerSession: (): Promise<undefined> => Promise.resolve(undefined) }));
vi.mock("@workspace/client/lib/contexts/identity/session/load-server-session", () => ({ serverRenderedSessionOf: (): string => "guest-session" }));
vi.mock("@workspace/client/lib/security/security-nonce", () => ({
	readSecurityNonce: (): Promise<string> => Promise.resolve("nonce-1"),
	nonceProps: (nonce: string): { readonly nonce: string } => ({ nonce }),
}));
vi.mock("@workspace/client/lib/i18n/request-language", () => ({ readRequestLanguage: (): Promise<string> => Promise.resolve("ms") }));
vi.mock("@workspace/ui/components/app-document-shell", () => ({
	AppDocumentShell: ({ lang, children }: { readonly lang: string; readonly children: React.ReactNode }): React.JSX.Element => {
		seen.language = lang;
		return <div>{children}</div>;
	},
}));
vi.mock("@workspace/ui/components/redux-devtools-guard", () => ({ ReduxDevToolsGuard: NOTHING }));
vi.mock("@workspace/client/lib/navigation/navigation-progress", () => ({ AppNavigationProgress: Passthrough }));
vi.mock("@workspace/client/lib/i18n/app-language-provider", () => ({ AppLanguageProvider: Passthrough }));
vi.mock("@workspace/client/lib/url-state/url-state-provider", () => ({ UrlStateProvider: Passthrough }));
vi.mock("@workspace/client/lib/api/query-provider", () => ({ QueryProvider: Passthrough }));
vi.mock("@/components/admin-client-auth-wrapper", () => ({
	AdminClientAuthWrapper: ({ serverSession, children }: { readonly serverSession: string; readonly children: React.ReactNode }): React.JSX.Element => {
		seen.serverSession = serverSession;
		return <>{children}</>;
	},
}));
vi.mock("@workspace/ui/components/theme-provider", () => ({
	ThemeProvider: ({ nonce, children }: { readonly nonce: string; readonly children: React.ReactNode }): React.JSX.Element => {
		seen.themeNonce = nonce;
		return <>{children}</>;
	},
}));
vi.mock("@workspace/ui/components/toast", () => ({ Toaster: NOTHING }));

const { default: RootLayout, metadata } = await import("../layout");

afterEach((): void => {
	cleanup();
});

describe("RootLayout", () => {
	it("renders the page in the request's language, for the session the server saw, with the request's nonce", async () => {
		render(await RootLayout({ children: <p>page</p> }));

		expect(screen.getByText("page")).toBeTruthy();
		expect(seen.language).toBe("ms");
		expect(seen.serverSession).toBe("guest-session");
		expect(seen.themeNonce).toBe("nonce-1");
	});

	it("names the browser tab after the brand", () => {
		expect(metadata.title).toBe(`${BRAND_NAME} Admin`);
	});
});
