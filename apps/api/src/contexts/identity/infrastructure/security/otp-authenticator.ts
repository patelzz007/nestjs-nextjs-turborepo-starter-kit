import { Injectable } from "@nestjs/common";
import { BackupCodeGenerator, TotpAuthenticator } from "@kit/mfa";
import { BACKUP_CODE_CHARSET, BACKUP_CODE_COUNT, BACKUP_CODE_LENGTH } from "@workspace/shared";

import type { AuthenticatorPort } from "../../application/ports/authenticator.port";
import type { TotpVerification } from "../../domain/aggregates/two-factor-enrollment.aggregate";

/** TOTP and backup codes through `@kit/mfa`, with the shared backup-code alphabet and set size. */
@Injectable()
export class OtpAuthenticator implements AuthenticatorPort {
	private readonly totp: TotpAuthenticator = new TotpAuthenticator();
	private readonly backupCodes: BackupCodeGenerator = new BackupCodeGenerator({ count: BACKUP_CODE_COUNT, length: BACKUP_CODE_LENGTH, charset: BACKUP_CODE_CHARSET });

	public generateSecret(): string {
		return this.totp.generateSecret();
	}

	public keyUri(input: { readonly issuer: string; readonly label: string; readonly secret: string }): string {
		return this.totp.keyUri(input);
	}

	public verify(token: string, secret: string, afterTimeStep: number | null): TotpVerification {
		return this.totp.verify(token, secret, afterTimeStep);
	}

	public generateBackupCodes(): string[] {
		return this.backupCodes.generate();
	}
}
