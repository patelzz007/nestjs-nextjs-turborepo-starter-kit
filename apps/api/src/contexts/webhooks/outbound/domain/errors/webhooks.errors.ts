import type { WebhookErrorCode } from "@kit/webhook";

import type { DomainErrorCode } from "../../../../../platform/domain/errors/error-codes";

// The webhook errors are @kit/webhook's (ADR 082). Every code they carry must be on this product's list, so the
// global exception filter maps them; a kit code missing from it stops this line compiling.
export const WEBHOOK_ERROR_CODES_ARE_MAPPED: WebhookErrorCode extends DomainErrorCode ? true : false = true;

export {
	WebhookDeliveryInProgressError,
	WebhookDeliveryNotFoundError,
	WebhookEndpointChangedError,
	WebhookEndpointLimitReachedError,
	WebhookEndpointNotActiveError,
	WebhookEndpointNotFoundError,
	WebhookEndpointUrlRefusedError,
	WebhooksNotConfiguredError,
} from "@kit/webhook";
