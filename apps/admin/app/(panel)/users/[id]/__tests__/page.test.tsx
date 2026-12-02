import { afterEach, describe, expect, it, vi } from "vitest";

import UserDetailPage from "../page";

const { userDetailQuery, permissionsQuery } = vi.hoisted(() => ({ userDetailQuery: vi.fn(), permissionsQuery: vi.fn() }));
const USER_ID = "6f1c2b3a-4d5e-4f60-8a7b-9c0d1e2f3a4b";

vi.mock("next/navigation", () => ({
	notFound: (): void => {
		throw new Error("NEXT_NOT_FOUND");
	},
	redirect: (): void => {
		throw new Error("NEXT_REDIRECT");
	},
}));

vi.mock("@/lib/admin-server-api", () => ({
	createAdminServerCaller: (): object => ({
		auth: { adminUserDetail: { query: userDetailQuery } },
		admin: { permissions: { list: { query: permissionsQuery } } },
	}),
}));

afterEach(() => {
	vi.clearAllMocks();
});

describe("UserDetailPage", () => {
	it("renders the 404 page for a malformed id without calling the API", async () => {
		await expect(UserDetailPage({ params: Promise.resolve({ id: "not-a-uuid" }), searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_NOT_FOUND");
		expect(userDetailQuery).not.toHaveBeenCalled();
	});

	it("prefetches the user and the grant tree's page of permissions for a well-formed id", async () => {
		userDetailQuery.mockResolvedValue({ data: { id: USER_ID } });
		permissionsQuery.mockResolvedValue({ data: [] });

		const page = await UserDetailPage({ params: Promise.resolve({ id: USER_ID }), searchParams: Promise.resolve({}) });

		expect(userDetailQuery).toHaveBeenCalledWith({ userId: USER_ID });
		expect(permissionsQuery).toHaveBeenCalledTimes(1);
		expect(page.props).toMatchObject({ userId: USER_ID });
	});
});
