import { describe, expect, it } from "vitest";

import { PasswordBreachedError } from "../../../domain/errors/identity.errors";
import { EmailAddress } from "../../../domain/value-objects/email-address.value-object";
import { accountState, FakeBreachCheck, FakeCredentialCrypto, FakeIdentityTokens, InMemoryIdentityStore } from "../../__tests__/fakes/identity.fakes";
import { AccountProvisioningService } from "../account-provisioning.service";

const BREACHED = "Breached-Password-1";

function service(store: InMemoryIdentityStore, breachCheck: FakeBreachCheck): AccountProvisioningService {
	return new AccountProvisioningService(
		store.uow,
		new FakeCredentialCrypto(),
		new FakeIdentityTokens(),
		{ ensureDefaultRole: (): Promise<void> => Promise.resolve() },
		breachCheck,
	);
}

describe("AccountProvisioningService and breached passwords", () => {
	it("refuses a breached password for a new account (invite registration, onboarding)", async () => {
		const provisioning = service(new InMemoryIdentityStore(), new FakeBreachCheck(new Set([BREACHED])));

		await expect(provisioning.hashPassword(BREACHED)).rejects.toBeInstanceOf(PasswordBreachedError);
		await expect(provisioning.checkOnboardingCredentials({ email: "new@example.com", password: BREACHED })).rejects.toBeInstanceOf(PasswordBreachedError);
		await expect(provisioning.hashPassword("Fine-Password-2")).resolves.toBe("hash:Fine-Password-2");
	});

	it("doesn't check the password of an EXISTING account, which only proves it knows its current one", async () => {
		const store = new InMemoryIdentityStore();
		store.accounts.seed(accountState({ id: "user-1", email: EmailAddress.of("old@example.com"), passwordHash: `hash:${BREACHED}` }));
		const breachCheck = new FakeBreachCheck(new Set([BREACHED]));

		await expect(service(store, breachCheck).checkOnboardingCredentials({ email: "old@example.com", password: BREACHED })).resolves.toEqual({
			kind: "existing",
			userId: "user-1",
		});
		expect(breachCheck.checked).toEqual([]);
	});
});

describe("AccountProvisioningService for tenants", () => {
	it("hands the default role to authorization's port", async () => {
		const ensured: string[] = [];
		const provisioning = new AccountProvisioningService(
			new InMemoryIdentityStore().uow,
			new FakeCredentialCrypto(),
			new FakeIdentityTokens(),
			{
				ensureDefaultRole: (userId: string): Promise<void> => {
					ensured.push(userId);
					return Promise.resolve();
				},
			},
			new FakeBreachCheck(new Set()),
		);

		await provisioning.ensureDefaultRole("user-1");

		expect(ensured).toEqual(["user-1"]);
	});

	it("says whether an address already has an account, whatever its case", async () => {
		const store = new InMemoryIdentityStore();
		store.accounts.seed(accountState({ id: "user-1", email: EmailAddress.of("old@example.com") }));
		const provisioning = service(store, new FakeBreachCheck(new Set()));

		await expect(provisioning.accountExists("OLD@example.com")).resolves.toBe(true);
		await expect(provisioning.accountExists("new@example.com")).resolves.toBe(false);
	});

	it("sends a verification email only to an existing account that still awaits verification", async () => {
		const store = new InMemoryIdentityStore();
		store.accounts.seed(accountState({ id: "user-1", email: EmailAddress.of("pending@example.com"), emailVerifiedAt: null }));
		store.accounts.seed(accountState({ id: "user-2", email: EmailAddress.of("done@example.com") }));
		const provisioning = service(store, new FakeBreachCheck(new Set()));

		await provisioning.sendVerificationEmailIfUnverified("pending@example.com", "merchant");
		await provisioning.sendVerificationEmailIfUnverified("done@example.com", "merchant");
		await provisioning.sendVerificationEmailIfUnverified("nobody@example.com", "merchant");

		expect(store.emails.sent.map((email) => [email.kind, email.to])).toEqual([["verification", "pending@example.com"]]);
	});
});
