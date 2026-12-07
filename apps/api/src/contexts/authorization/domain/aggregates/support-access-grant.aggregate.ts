import { SUPPORT_ACCESS_GRANT_LIFECYCLE, SupportAccessGrantModeSchema, SupportAccessGrantStatusSchema, type EpochMs } from "@workspace/shared";
import type { z } from "zod";

import {
	SupportAccessGrantAggregate as KitSupportAccessGrantAggregate,
	type NewSupportAccessGrant as KitNewSupportAccessGrant,
	type SupportAccessGrantState as KitSupportAccessGrantState,
	type SupportGrantEvent,
	type SupportGrantModel,
} from "@kit/authorization";

import { SupportAccessGrantNotPendingError, SupportAccessGrantNotRevocableError } from "../errors/authorization.errors";
import { CorruptAggregateStateError } from "../../../../platform/domain/errors/corrupt-aggregate-state.error";

export { SUPPORT_TICKET_REF_MAX_LENGTH } from "@kit/authorization";

export type SupportAccessGrantStatus = z.output<typeof SupportAccessGrantStatusSchema>;
export type SupportAccessGrantMode = z.output<typeof SupportAccessGrantModeSchema>;
export type SupportAccessGrantState = KitSupportAccessGrantState<SupportAccessGrantStatus, SupportAccessGrantMode>;
export type NewSupportAccessGrant = KitNewSupportAccessGrant<SupportAccessGrantMode>;

/** This product's grant vocabulary, the shared lifecycle table and its errors. */
const SUPPORT_GRANT_MODEL: SupportGrantModel<SupportAccessGrantStatus, SupportAccessGrantMode> = {
	statusSchema: SupportAccessGrantStatusSchema,
	modeSchema: SupportAccessGrantModeSchema,
	requestedStatus: "PENDING_TENANT_APPROVAL",
	can: (event: SupportGrantEvent, status: SupportAccessGrantStatus): boolean => SUPPORT_ACCESS_GRANT_LIFECYCLE.can(event, status),
	targetOf: (event: SupportGrantEvent): SupportAccessGrantStatus => SUPPORT_ACCESS_GRANT_LIFECYCLE.targetOf(event),
	notPending: (): Error => new SupportAccessGrantNotPendingError(),
	notRevocable: (): Error => new SupportAccessGrantNotRevocableError(),
	corruptState: (grantId: string): Error => new CorruptAggregateStateError("SupportAccessGrant", grantId),
};

/**
 * Just-in-time support access to one tenant — `@kit/authorization`'s aggregate over this product's lifecycle
 * ({@link SUPPORT_ACCESS_GRANT_LIFECYCLE}, `@workspace/shared`): requested → approved by a tenant owner → revoked or
 * expired; every move compared-and-set on the loaded status.
 */
export class SupportAccessGrantAggregate extends KitSupportAccessGrantAggregate<SupportAccessGrantStatus, SupportAccessGrantMode> {
	private constructor(state: SupportAccessGrantState) {
		super(state, SUPPORT_GRANT_MODEL);
	}

	public static request(grant: NewSupportAccessGrant, now: EpochMs): SupportAccessGrantAggregate {
		return new SupportAccessGrantAggregate(KitSupportAccessGrantAggregate.requestedState(grant, SUPPORT_GRANT_MODEL, now));
	}

	public static rehydrate(state: SupportAccessGrantState): SupportAccessGrantAggregate {
		return new SupportAccessGrantAggregate(KitSupportAccessGrantAggregate.validState(state, SUPPORT_GRANT_MODEL));
	}
}
