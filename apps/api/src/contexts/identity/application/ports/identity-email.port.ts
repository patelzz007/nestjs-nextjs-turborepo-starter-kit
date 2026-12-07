import type { EmailSendResult, EpochMs } from "@workspace/shared";

/** What a magic-link email carries: both secrets (sent once, never stored) and the link's lifetime. */
export interface MagicLinkEmailSecrets {
	readonly token: string;
	readonly code: string;
	readonly expiresInMinutes: number;
}

/**
 * The emails identity sends. Bound to the unit of work that makes the business write, so the
 * request commits with it through notifications' transactional email port (ADR 060).
 */
export interface IdentityEmailPort {
	sendVerificationEmail(email: string, verificationToken: string, clientType: string | undefined): Promise<void>;
	sendPasswordResetEmail(email: string, resetToken: string, clientType: string | undefined): Promise<void>;
	/** A magic link and its code; `clientType` picks the app the link opens. */
	sendMagicLinkEmail(email: string, link: MagicLinkEmailSecrets, clientType: string | undefined): Promise<void>;
	sendAccountLockedEmail(email: string, lockedUntil: EpochMs): Promise<void>;
	sendPasswordChangedEmail(email: string): Promise<void>;
	sendTwoFactorEnabledEmail(email: string): Promise<void>;
	sendTwoFactorDisabledEmail(email: string): Promise<void>;
	/** A passkey was added to the account (NIST SP 800-63B §6.1.2.1: a new authenticator is announced out of band, ADR 080). */
	sendPasskeyAddedEmail(email: string, passkeyName: string): Promise<void>;
	sendPasskeyRemovedEmail(email: string, passkeyName: string): Promise<void>;
	sendLoginVerificationEmail(email: string, verificationCode: string, deviceInfo: string, ipAddress: string): Promise<EmailSendResult>;
	sendMfaRecoveryUserNotification(email: string, title: string, message: string): Promise<void>;
	sendMfaRecoveryAdminNotification(email: string, title: string, message: string): Promise<void>;
}
