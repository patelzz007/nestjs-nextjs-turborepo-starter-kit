// @vitest-environment jsdom
// The root layout reads the request once on the server (session, nonce, language) and hands each to the provider
// that needs it. The document shell and the providers are probes; each has its own suite.
import { cleanup, render, screen } from "@testing-library/react";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

interface Seen {
	language: string | undefined;
	serverSession: string | undefined;
}

const seen = vi.hoisted((): Seen => ({ language: undefined, serverSession: undefined }));

function Passthrough({ children }: { readonly children?: React.ReactNode }): React.JSX.Element {
	return <>{children}</>;
}

const NOTHING = (): null => null;

vi.mock("@workspace/ui/globals.css", () => ({}));
vi.mock("../merchant-theme.css", () => ({}));
vi.mock("@workspace/ui/fonts/bricolage-grotesque", () => ({ bricolageGrotesque: { variable: "font-a" } }));
vi.mock("@workspace/ui/fonts/geist-mono", () => ({ geistMono: { variable: "font-b" } }));
vi.mock("@workspace/ui/fonts/geist-sans", () => ({ geistSans: { variable: "font-c" } }));
vi.mock("@workspace/ui/fonts/jetbrains-mono", () => ({ jetBrainsMono: { variable: "font-d" } }));
vi.mock("@/lib/merchant-server-api", () => ({ loadMerchantServerSession: (): Promise<undefined> => Promise.resolve(undefined) }));
vi.mock("@workspace/client/lib/contexts/identity/session/load-server-session", () => ({ serverRenderedSessionOf: (): string => "guest-session" }));
vi.mock("@workspace/client/lib/security/security-nonce", () => ({ readSecurityNonce: (): Promise<string> => Promise.resolve("nonce-1"), nonceProps: (): object => ({}) }));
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
vi.mock("@/lib/session/root-provider", () => ({
	MerchantRootProvider: ({ serverSession, children }: { readonly serverSession: string; readonly children: React.ReactNode }): React.JSX.Element => {
		seen.serverSession = serverSession;
		return <>{children}</>;
	},
}));
vi.mock("@workspace/ui/components/theme-provider", () => ({ ThemeProvider: Passthrough }));
vi.mock("@workspace/ui/components/toast", () => ({ Toaster: NOTHING }));

const { default: RootLayout } = await import("../layout");

afterEach(() => {
	cleanup();
});

describe("RootLayout", () => {
	it("renders the page in the request's language, for the session the server saw", async () => {
		render(await RootLayout({ children: <p>page</p> }));

		expect(screen.getByText("page")).toBeTruthy();
		expect(seen.language).toBe("ms");
		expect(seen.serverSession).toBe("guest-session");
	});
});
