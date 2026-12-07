import {
	MAX_PASSKEY_TRANSPORTS,
	MAX_PASSKEYS_PER_ACCOUNT,
	PasskeyAuthenticationOptionsSchema,
	PasskeyAuthenticationResponseSchema,
	PasskeyDeviceTypeSchema,
	PasskeyNameSchema,
	PasskeyRegistrationOptionsSchema,
	PasskeyRegistrationResponseSchema,
	PasskeyTransportSchema,
} from "@kit/passkeys/contracts";
import { z } from "zod";

import { EpochMsSchema } from "../../../schemas/api/common";
import { PlainMessageResponseSchema } from "../../../schemas/api/message";
import { UuidParamSchema } from "../../../schemas/domain/platform/param-schemas";

// ── Passkeys (WebAuthn, ADR 080) ────────────────────────────────────────────
//
// The JSON shapes of the two WebAuthn ceremonies and the native app association files are `@kit/passkeys`'s
// (its browser-safe `/contracts` entry, re-exported here under their established names); this file adds the API's
// own requests and answers around them.
export {
	ANDROID_LOGIN_CREDENTIALS_RELATION,
	AndroidAssetLinksSchema,
	AppleAppSiteAssociationSchema,
	MAX_PASSKEYS_PER_ACCOUNT,
	PASSKEY_CREDENTIAL_ID_MAX_LENGTH,
	PASSKEY_NAME_MAX_LENGTH,
	PasskeyAppAssociationsSchema,
	PasskeyAuthenticationOptionsSchema,
	PasskeyAuthenticationResponseSchema,
	PasskeyCredentialDescriptorSchema,
	PasskeyCredentialIdSchema,
	PasskeyDeviceTypeSchema,
	PasskeyNameSchema,
	PasskeyRegistrationOptionsSchema,
	PasskeyRegistrationResponseSchema,
	PasskeyTransportSchema,
	ReportedPasskeyTransportsSchema,
	type AndroidAssetLinks,
	type AppleAppSiteAssociation,
	type PasskeyAppAssociations,
	type PasskeyAuthenticationOptions,
	type PasskeyAuthenticationResponse,
	type PasskeyDeviceType,
	type PasskeyRegistrationOptions,
	type PasskeyRegistrationResponse,
	type PasskeyTransport,
} from "@kit/passkeys/contracts";

// ── Managing the signed-in account's passkeys ───────────────────────────────

/** One of the signed-in account's passkeys, as the settings page lists it (never the public key). */
export const PasskeySchema = z.object({
	id: z.uuid(),
	name: PasskeyNameSchema,
	deviceType: PasskeyDeviceTypeSchema,
	/** A synced passkey that the provider reports as backed up (it survives losing this device). */
	backedUp: z.boolean(),
	transports: z.array(PasskeyTransportSchema).max(MAX_PASSKEY_TRANSPORTS),
	createdAt: EpochMsSchema,
	lastUsedAt: EpochMsSchema.nullable(),
});

export type Passkey = z.output<typeof PasskeySchema>;

/** `GET /auth/passkeys`: the account's live passkeys, newest first. */
export const PasskeyListSchema = z.object({
	passkeys: z.array(PasskeySchema).max(MAX_PASSKEYS_PER_ACCOUNT),
});

export type PasskeyList = z.output<typeof PasskeyListSchema>;

/** `POST /auth/passkeys/registration/options`: adding a sign-in credential needs the password again (ADR 080). */
export const StartPasskeyRegistrationSchema = z
	.object({
		password: z.string().min(1, "Password is required"),
	})
	.strict();

export type StartPasskeyRegistrationInput = z.output<typeof StartPasskeyRegistrationSchema>;

/** A ceremony's options and the id of the single-use challenge they carry (sent back with the response). */
export const PasskeyRegistrationOptionsResponseSchema = z.object({
	challengeId: z.uuid(),
	options: PasskeyRegistrationOptionsSchema,
});

export type PasskeyRegistrationOptionsResponse = z.output<typeof PasskeyRegistrationOptionsResponseSchema>;

/** `POST /auth/passkeys/registration`: the new credential, the challenge it answers and its name. */
export const CompletePasskeyRegistrationSchema = z
	.object({
		challengeId: z.uuid(),
		name: PasskeyNameSchema,
		response: PasskeyRegistrationResponseSchema,
	})
	.strict();

export type CompletePasskeyRegistrationInput = z.output<typeof CompletePasskeyRegistrationSchema>;

/** The `:passkeyId` path parameter. */
export const PasskeyPathSchema = z.object({ passkeyId: UuidParamSchema }).strict();

export type PasskeyPath = z.output<typeof PasskeyPathSchema>;

/** `PATCH /auth/passkeys/:passkeyId` body. */
export const RenamePasskeyBodySchema = z.object({ name: PasskeyNameSchema }).strict();

export type RenamePasskeyBody = z.output<typeof RenamePasskeyBodySchema>;

/** `PATCH /auth/passkeys/:passkeyId`, path and body. */
export const RenamePasskeySchema = z.object({ passkeyId: UuidParamSchema, name: PasskeyNameSchema }).strict();

export type RenamePasskeyInput = z.output<typeof RenamePasskeySchema>;

export const PasskeyMessageResponseSchema = PlainMessageResponseSchema;

export type PasskeyMessageResponse = z.output<typeof PasskeyMessageResponseSchema>;

// ── Signing in with a passkey ───────────────────────────────────────────────

/** Sign-in options and the id of the single-use challenge they carry. */
export const PasskeyAuthenticationOptionsResponseSchema = z.object({
	challengeId: z.uuid(),
	options: PasskeyAuthenticationOptionsSchema,
});

export type PasskeyAuthenticationOptionsResponse = z.output<typeof PasskeyAuthenticationOptionsResponseSchema>;

/** `POST /auth/login/2fa/passkey/options`: the second step of a password sign-in (the `tempToken` it answered). */
export const PasskeySecondFactorOptionsSchema = z
	.object({
		tempToken: z.string().min(1),
	})
	.strict();

export type PasskeySecondFactorOptionsInput = z.output<typeof PasskeySecondFactorOptionsSchema>;

/** `POST /auth/login/2fa/passkey`: complete a password sign-in with a passkey instead of a TOTP code. */
export const LoginPasskeySecondFactorSchema = z
	.object({
		tempToken: z.string().min(1),
		challengeId: z.uuid(),
		response: PasskeyAuthenticationResponseSchema,
	})
	.strict();

export type LoginPasskeySecondFactorInput = z.output<typeof LoginPasskeySecondFactorSchema>;

/** `POST /auth/login/passkey/options`: a passwordless sign-in names no account (discoverable credentials). */
export const PasswordlessPasskeyOptionsSchema = z.object({}).strict();

export type PasswordlessPasskeyOptionsInput = z.output<typeof PasswordlessPasskeyOptionsSchema>;

/** `POST /auth/login/passkey`: a passwordless sign-in; the passkey names the account. */
export const LoginPasswordlessPasskeySchema = z
	.object({
		challengeId: z.uuid(),
		response: PasskeyAuthenticationResponseSchema,
	})
	.strict();

export type LoginPasswordlessPasskeyInput = z.output<typeof LoginPasswordlessPasskeySchema>;
