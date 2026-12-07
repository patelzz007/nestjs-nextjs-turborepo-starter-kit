// @kit/mfa — second factors: TOTP (RFC 6238 over otplib, with skew allowance and replay protection) and one-time
// backup codes. Server-only. Passkeys are `@kit/passkeys`.

export { BackupCodeGenerator, DEFAULT_BACKUP_CODE_CHARSET, DEFAULT_BACKUP_CODE_COUNT, DEFAULT_BACKUP_CODE_LENGTH, type BackupCodeOptions } from "./backup-codes";
export { TOTP_EPOCH_TOLERANCE_SECONDS, TOTP_PERIOD_SECONDS, TotpAuthenticator, type TotpVerification } from "./totp-authenticator";
