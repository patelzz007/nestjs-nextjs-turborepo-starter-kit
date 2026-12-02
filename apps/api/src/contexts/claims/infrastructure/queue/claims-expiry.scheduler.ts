import { InjectQueue } from "@nestjs/bullmq";
import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { QUEUE_NAMES, RewardsMaintenanceJobSchema } from "@workspace/shared";

import { TypedConfigService } from "../../../../config/typed-config.service";
import type { MaintenanceSchedulerQueue } from "../../../../platform/infrastructure/jobs/maintenance-scheduler";
import { MaintenanceSchedulerRegistry } from "../../../../platform/infrastructure/jobs/maintenance-scheduler.registry";

const MS_PER_MINUTE = 60_000;
/** Overdue claims are expired every 10 minutes (a claim is valid for days). */
const CLAIM_EXPIRY_INTERVAL_MS = 10 * MS_PER_MINUTE;
/** Byte-stable scheduler ids: the legacy rewards jobs registered the same ones, so a deploy replaces them. */
const EXPIRE_PENDING_SCHEDULER_ID = "claims-expire-pending";
const EXPIRE_REFERRER_SCHEDULER_ID = "claims-expire-referrer";
/** Holds last minutes, so an unclaimed unit goes back within a minute of its hold ending. */
const CLAIM_HOLD_EXPIRY_INTERVAL_MS = MS_PER_MINUTE;
const EXPIRE_HOLDS_SCHEDULER_ID = "claims-expire-holds";
/** Owed referrer-credit emails are swept every minute (the email is user-facing; the normal path requests it right after the checkout). */
const REFERRER_CREDIT_EMAILS_INTERVAL_MS = MS_PER_MINUTE;
/** Byte-stable: the legacy rewards job registered the same id. */
const REFERRER_CREDIT_EMAILS_SCHEDULER_ID = "rewards-referral-credit-notify";

/** Registers the repeatable claim-expiry jobs and the referrer-credit email sweeper (only when BullMQ is in use). */
@Injectable()
export class ClaimsExpiryScheduler implements OnModuleInit {
	public constructor(
		@Inject(MaintenanceSchedulerRegistry) private readonly schedulers: Pick<MaintenanceSchedulerRegistry, "add">,
		@Inject(TypedConfigService) private readonly config: Pick<TypedConfigService, "useBullMq">,
		@InjectQueue(QUEUE_NAMES.claimsExpirePending) private readonly expirePendingQueue: MaintenanceSchedulerQueue,
		@InjectQueue(QUEUE_NAMES.claimsExpireReferrer) private readonly expireReferrerQueue: MaintenanceSchedulerQueue,
		@InjectQueue(QUEUE_NAMES.claimsExpireHolds) private readonly expireHoldsQueue: MaintenanceSchedulerQueue,
		@InjectQueue(QUEUE_NAMES.rewardsReferralCreditNotify) private readonly referrerCreditEmailsQueue: MaintenanceSchedulerQueue,
	) {}

	public onModuleInit(): void {
		if (!this.config.useBullMq) {
			return;
		}
		const data = RewardsMaintenanceJobSchema.parse({});
		this.schedulers.add(this.expirePendingQueue, {
			queueName: QUEUE_NAMES.claimsExpirePending,
			schedulerId: EXPIRE_PENDING_SCHEDULER_ID,
			everyMs: CLAIM_EXPIRY_INTERVAL_MS,
			jobName: "expire-pending",
			data,
		});
		this.schedulers.add(this.expireReferrerQueue, {
			queueName: QUEUE_NAMES.claimsExpireReferrer,
			schedulerId: EXPIRE_REFERRER_SCHEDULER_ID,
			everyMs: CLAIM_EXPIRY_INTERVAL_MS,
			jobName: "expire-referrer",
			data,
		});
		this.schedulers.add(this.expireHoldsQueue, {
			queueName: QUEUE_NAMES.claimsExpireHolds,
			schedulerId: EXPIRE_HOLDS_SCHEDULER_ID,
			everyMs: CLAIM_HOLD_EXPIRY_INTERVAL_MS,
			jobName: "expire-holds",
			data,
		});
		this.schedulers.add(this.referrerCreditEmailsQueue, {
			queueName: QUEUE_NAMES.rewardsReferralCreditNotify,
			schedulerId: REFERRER_CREDIT_EMAILS_SCHEDULER_ID,
			everyMs: REFERRER_CREDIT_EMAILS_INTERVAL_MS,
			jobName: "deliver-pending",
			data,
		});
	}
}
