import { domainError } from "../../../../platform/domain/errors/domain-error-factory";

/** Tiers are off for this deployment (the `customer-tiers` flag), so there is no tier page to show (plan A-10: one line over the factory). */
export class TiersDisabledError extends domainError("TIERS_DISABLED", "Tiers are not available.") {}
