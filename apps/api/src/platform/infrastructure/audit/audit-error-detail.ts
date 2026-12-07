import { auditErrorDetail as kitAuditErrorDetail, type AuditErrorDetailOptions } from "@kit/audit";
import type { AuditErrorDetail, CaughtValue } from "@workspace/shared";

import { readCaughtErrorMessage } from "@kit/core";

// The error detail is @kit/audit's; the API reads a non-Error's message the way its providers reject (a Resend-like
// `{ code, message }` object), as before the move.
export { NON_ERROR_THROWN, redactErrorText } from "@kit/audit";

/** What the server knew about a failure, for the audit row and the transaction log. Never sent to the caller. */
export function auditErrorDetail(caught: CaughtValue, options: Omit<AuditErrorDetailOptions, "readMessage">): AuditErrorDetail {
	return kitAuditErrorDetail(caught, { ...options, readMessage: readCaughtErrorMessage });
}
