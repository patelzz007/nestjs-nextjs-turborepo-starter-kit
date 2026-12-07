import { Inject, Injectable } from "@nestjs/common";

import type { CommandAuditPort, SystemCommandAuditEntry } from "@kit/core";
import { AuditTrailService } from "./audit-trail.service";

@Injectable()
export class AuditTrailCommandAudit implements CommandAuditPort {
	public constructor(@Inject(AuditTrailService) private readonly auditTrail: Pick<AuditTrailService, "recordSystemCommand">) {}

	public record(entry: SystemCommandAuditEntry): Promise<void> {
		return this.auditTrail.recordSystemCommand(entry);
	}
}
