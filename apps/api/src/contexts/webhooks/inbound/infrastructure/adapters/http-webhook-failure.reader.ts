// ============================================
// http-webhook-failure.reader.ts - What status a thrown error is answered with (ADR 081)
// ============================================
// The received-webhook log records the HTTP status the provider really got. The global exception filter
// maps an error through `mapCaughtError`; this reads an error the same way, so the row and the response
// cannot disagree.

import { Injectable } from "@nestjs/common";
import { RECEIVED_WEBHOOK_ERROR_SUMMARY_MAX_LENGTH, type CaughtValue } from "@workspace/shared";

import { mapCaughtError } from "../../../../../platform/presentation/http/errors/map-domain-error";
import type { WebhookFailure, WebhookFailureReaderPort } from "../../application/ports/webhook-failure-reader.port";

/** Never echo an unexpected error's own message: only what a client would see. */
const MAPPING_OPTIONS = { exposeInternalErrors: false };

@Injectable()
export class HttpWebhookFailureReader implements WebhookFailureReaderPort {
	public read(error: CaughtValue): WebhookFailure {
		const mapped = mapCaughtError(error, MAPPING_OPTIONS);
		return { httpStatus: mapped.httpStatus, summary: `${mapped.code}: ${mapped.message}`.slice(0, RECEIVED_WEBHOOK_ERROR_SUMMARY_MAX_LENGTH) };
	}
}
