// ============================================
// packages/client/src/lib/contexts/identity/session/client-auth-wrapper.tsx
// The Next.js bridge of the auth provider, shared by every app: it turns
// "leave the session's pages" into App Router navigation.
// ============================================
"use client";

import type { AuthClientType } from "@workspace/shared";
import { usePathname } from "next/navigation";
import { useProgressRouter } from "../../../navigation/use-progress-router";
import { useCallback, useEffect, useRef, type JSX, type ReactNode } from "react";

import { AuthProvider } from "../index";
import { ProfileLanguageSync } from "../profile/profile-language-sync";
import type { ServerRenderedSession } from "./server-rendered-session";
import { appRoute } from "../../../navigation/app-route";

export interface ClientAuthWrapperProps {
	readonly children: ReactNode;
	/**
	 * Where unauthenticated users are redirected (client-side) when an API
	 * call 401s. @default "/auth/login"
	 */
	readonly redirectPath?: string | undefined;
	/** Which frontend this is — picks its isolated cookie set and cross-tab channel. */
	readonly clientType: AuthClientType;
	/**
	 * When a 401 invalidates the session, navigation to `redirectPath` only
	 * happens if this returns true. Defaults to always redirect.
	 */
	readonly shouldRedirectOnUnauthorized?: (() => boolean) | undefined;
	/** Skip `GET /auth/me` on mount when false (auth / onboarding routes). @default true */
	readonly revalidateSessionEnabled?: boolean | undefined;
	/** Did the server see a session cookie? `false` skips only the on-mount revalidation (a guest has nothing to restore). @default true */
	readonly sessionHint?: boolean | undefined;
	/** The session the server rendered the page for (`loadServerRenderedSession`): the auth store starts from it. */
	readonly serverSession?: ServerRenderedSession | undefined;
	/** Headers added to every API call, read as each request is sent (see `AuthProviderProps.requestHeaders`). */
	readonly requestHeaders?: (() => Readonly<Record<string, string>>) | undefined;
}

/** The pathname part of an app-relative URL (`/auth/login?redirect=…` → `/auth/login`). */
function pathnameOf(url: string): string {
	// `split` always yields the part before the first `?` or `#` (the whole URL when it has neither).
	const [pathname = url] = url.split(/[?#]/u);
	return pathname;
}

export function ClientAuthWrapper({
	children,
	redirectPath = "/auth/login",
	clientType,
	shouldRedirectOnUnauthorized,
	revalidateSessionEnabled,
	sessionHint,
	serverSession,
	requestHeaders,
}: ClientAuthWrapperProps): JSX.Element {
	const router = useProgressRouter();
	const pathname = usePathname();
	// Where a session exit is heading. Once that navigation has committed (the
	// pathname arrived there), the route is refreshed so the server layouts —
	// which persist across client navigations — render again without the
	// session. Event-driven: no timer guessing when the navigation is done.
	const exitTargetRef = useRef<string | null>(null);

	useEffect((): void => {
		if (exitTargetRef.current !== null && exitTargetRef.current === pathname) {
			exitTargetRef.current = null;
			router.refresh();
		}
	}, [pathname, router]);

	const leaveSession = useCallback(
		(url: string): void => {
			const target: string = pathnameOf(url);
			if (target === pathname) {
				router.refresh();
				return;
			}
			exitTargetRef.current = target;
			router.replace(appRoute(url));
		},
		[pathname, router],
	);

	return (
		<AuthProvider
			onUnauthorizedRedirect={redirectPath}
			leaveSession={leaveSession}
			clientType={clientType}
			shouldRedirectOnUnauthorized={shouldRedirectOnUnauthorized}
			revalidateSessionEnabled={revalidateSessionEnabled}
			sessionHint={sessionHint}
			serverSession={serverSession}
			requestHeaders={requestHeaders}>
			{/* The signed-in person's language follows them across devices (5.2). */}
			<ProfileLanguageSync />
			{children}
		</AuthProvider>
	);
}
