// The ceremonies themselves are proved in @kit/passkeys with a software authenticator; this spec covers what the
// adapter adds: this deployment's relying party, the challenge lifetime, and the log line of a refusal.

import { Logger } from "@nestjs/common";
import { ANDROID_LOGIN_CREDENTIALS_RELATION, type PasskeyAuthenticationResponse, type PasskeyRegistrationResponse } from "@workspace/shared";
import { describe, expect, it, vi } from "vitest";

import { createTestApiConfig } from "../../../../../../e2e/support/test-api-env";
import type { PasskeysConfig } from "../../../../../config/api-config.schema";
import { TypedConfigService } from "../../../../../config/typed-config.service";
import { WEB_AUTHN_CHALLENGE_TTL_MS } from "../../../domain/aggregates/web-authn-challenge.aggregate";
import { SimpleWebAuthnAdapter } from "../simple-web-authn.adapter";

const PASSKEYS: PasskeysConfig = {
	rpId: "example.com",
	rpName: "Starter",
	origins: ["https://example.com"],
	androidApp: { packageName: "com.example.starter", certFingerprints: ["14:6D:E9"] },
	appleAppIds: ["ABCDE12345.com.example.starter"],
};
const ACCOUNT = { userId: "019b76da-a810-7000-8000-0000000000a1", userName: "member@example.com", displayName: "Member" };
const NOT_BASE64URL_JSON = "bm90LWpzb24";

const adapter = (): SimpleWebAuthnAdapter => new SimpleWebAuthnAdapter(new TypedConfigService({ ...createTestApiConfig(), passkeys: PASSKEYS }));

describe("SimpleWebAuthnAdapter", () => {
	it("builds options for this deployment's relying party, with the challenge's lifetime as the timeout", async () => {
		const relyingParty = adapter();
		const registration = await relyingParty.registrationOptions(ACCOUNT, []);
		const authentication = await relyingParty.authenticationOptions([{ credentialId: "Y3JlZA", transports: ["internal"] }]);
		expect({ rp: registration.rp, timeout: registration.timeout, user: registration.user.id }).toStrictEqual({
			rp: { id: "example.com", name: "Starter" },
			timeout: WEB_AUTHN_CHALLENGE_TTL_MS,
			user: relyingParty.userHandleOf(ACCOUNT.userId),
		});
		expect(authentication).toMatchObject({ rpId: "example.com", timeout: WEB_AUTHN_CHALLENGE_TTL_MS, allowCredentials: [{ id: "Y3JlZA", type: "public-key" }] });
	});

	it("logs a refused ceremony and answers its reason", async () => {
		const warn = vi.spyOn(Logger.prototype, "warn").mockImplementation((): void => undefined);
		const relyingParty = adapter();
		const registration: PasskeyRegistrationResponse = {
			id: "Y3JlZA",
			rawId: "Y3JlZA",
			response: { clientDataJSON: NOT_BASE64URL_JSON, attestationObject: NOT_BASE64URL_JSON },
			clientExtensionResults: {},
			type: "public-key",
		};
		const assertion: PasskeyAuthenticationResponse = {
			id: "Y3JlZA",
			rawId: "Y3JlZA",
			response: { clientDataJSON: NOT_BASE64URL_JSON, authenticatorData: NOT_BASE64URL_JSON, signature: NOT_BASE64URL_JSON },
			clientExtensionResults: {},
			type: "public-key",
		};
		await expect(relyingParty.verifyRegistration(registration, (): boolean => true)).resolves.toMatchObject({ verified: false });
		await expect(
			relyingParty.verifyAuthentication(assertion, { credentialId: "Y3JlZA", transports: [], publicKey: "AA", counter: 0 }, (): boolean => true),
		).resolves.toMatchObject({
			verified: false,
		});
		expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event: "passkey.ceremony.rejected", ceremony: "registration" }));
		expect(warn).toHaveBeenCalledWith(expect.objectContaining({ event: "passkey.ceremony.rejected", ceremony: "authentication" }));
		warn.mockRestore();
	});

	it("serves the configured native apps' association files", () => {
		expect(adapter().appAssociations()).toStrictEqual({
			assetLinks: [
				{ relation: [ANDROID_LOGIN_CREDENTIALS_RELATION], target: { namespace: "android_app", package_name: "com.example.starter", sha256_cert_fingerprints: ["14:6D:E9"] } },
			],
			appleAppSiteAssociation: { webcredentials: { apps: ["ABCDE12345.com.example.starter"] } },
		});
	});
});
