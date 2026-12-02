// The code length is read from the shared schema at load: a schema without one is a programming error that must stop
// the module from loading, never a silently wrong length.
import { describe, expect, it, vi } from "vitest";

vi.mock("@workspace/shared", async (importOriginal) => ({
	...(await importOriginal<typeof import("@workspace/shared")>()),
	LoginVerificationCodeSchema: { maxLength: null },
}));

describe("VERIFICATION_CODE_LENGTH", () => {
	it("refuses to load when the shared code schema declares no length", async () => {
		await expect(import("@/contexts/tenancy/lib/team-invite/invite-form")).rejects.toThrow("LoginVerificationCodeSchema must declare the code length");
	});
});
