import { DomainError as KitDomainError } from "@kit/core";

import type { ErrorCode } from "./error-codes";

/** The kit's domain error narrowed to this product's code list: every error a context throws extends it. */
export abstract class DomainError extends KitDomainError {
	public abstract override readonly code: ErrorCode;
}
