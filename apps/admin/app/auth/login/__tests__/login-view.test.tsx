// @vitest-environment jsdom
// The admin login view: the shared login form in admin mode, landing on the requested path, offering the seeded demo
// logins only when there are some, with a footer link back to the main website. The form and the auth layout are
// probes; each has its own suite.
import { cleanup, render, screen } from "@testing-library/react";
import type { DemoAccount } from "@workspace/client/lib/contexts/identity/forms/login-form";
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { LoginView } from "../login-view";

interface LoginFormProbeProps {
	readonly mode: string;
	readonly redirectPath: string;
	readonly demoAccounts?: readonly DemoAccount[];
	readonly footer: React.ReactNode;
}

const { loginForm } = vi.hoisted(() => ({ loginForm: vi.fn<(props: LoginFormProbeProps) => void>() }));

vi.mock("@workspace/client/lib/contexts/identity/forms/login-form", () => ({
	LoginForm: (props: LoginFormProbeProps): React.JSX.Element => {
		loginForm(props);
		return <div>{props.footer}</div>;
	},
}));
vi.mock("@/contexts/identity/components/auth/admin-auth-layout", () => ({
	AdminAuthLayout: ({ title, children }: { readonly title: string; readonly children: React.ReactNode }): React.JSX.Element => (
		<main>
			<h1>{title}</h1>
			{children}
		</main>
	),
}));

const DEMO: readonly DemoAccount[] = [{ email: "superadmin@example.com", password: "Password123!", label: "Super admin" }];

/** The props the login form was last drawn with. */
function lastFormProps(): LoginFormProbeProps | undefined {
	return loginForm.mock.lastCall?.at(0);
}

afterEach((): void => {
	cleanup();
	loginForm.mockReset();
});

describe("LoginView", () => {
	it("draws the admin login form, landing on the requested path, with a link back to the main website", () => {
		render(<LoginView redirectPath="/users" webBaseUrl="https://example.com" demoAccounts={DEMO} />);

		expect(screen.getByRole("heading", { name: "Admin Login" })).toBeTruthy();
		expect(lastFormProps()).toMatchObject({ mode: "admin", redirectPath: "/users", demoAccounts: DEMO });
		expect(screen.getByRole("link", { name: "main website" }).getAttribute("href")).toBe("https://example.com");
	});

	it("offers no demo logins when there are none", () => {
		render(<LoginView redirectPath="/" webBaseUrl="https://example.com" demoAccounts={[]} />);

		expect(lastFormProps()).not.toHaveProperty("demoAccounts");
	});
});
