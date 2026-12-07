// Every refusal, logged and kept briefly (ADR 071): one `rate_limit.refused` log line (policy and subject kind,
// never an address or destination) and one entry in a capped Redis stream (the last ~10,000), which an admin page
// reads. Subjects are stored masked; beside each, an opaque reference (an HMAC of the subject) maps to the raw
// subject for a day in Redis, so "Lift penalty" works from a masked row without the address or id ever leaving
// the server.

import { createHmac } from "node:crypto";

import { caughtErrorLogFields } from "@kit/core";
import { CaughtValueSchema } from "@kit/core/contracts";
import type Redis from "ioredis";
import { z } from "zod";

import { RateLimitSubjectKindSchema } from "./contracts";
import type { RateLimitSubject, RateLimitSubjectKind } from "./rate-limiter.port";

/** Entries the stream keeps (approximate trim, `MAXLEN ~`). */
export const REFUSAL_STREAM_MAX_ENTRIES = 10_000;

/** How long a subject reference resolves: the penalties it lifts last at most a day. */
export const SUBJECT_REF_TTL_SECONDS = 86_400;
/** Hex characters of a subject reference (128 bits). */
const SUBJECT_REF_LENGTH = 32;
const SUBJECT_REF_PURPOSE = "rate-limits.subject-ref.v1";

/** Characters of an id kept before the mask. */
const VISIBLE_ID_CHARACTERS = 8;
const IPV4_SEPARATOR = ".";
const MASK = "•";

export interface RateLimitRefusal {
	readonly policyName: string;
	readonly subject: RateLimitSubject;
	readonly penalized: boolean;
}

export interface RecordedRefusal {
	readonly policyName: string;
	readonly subjectKind: RateLimitSubjectKind;
	readonly maskedSubject: string;
	/** Opaque: {@link RateLimitRefusalLog.resolveSubject} turns it back into the subject for a day. */
	readonly subjectRef: string;
	readonly penalized: boolean;
	readonly atEpochMs: number;
}

const SubjectKindSchema = RateLimitSubjectKindSchema;
const StreamFieldsSchema = z.tuple([
	z.literal("policy"),
	z.string(),
	z.literal("kind"),
	SubjectKindSchema,
	z.literal("subject"),
	z.string(),
	z.literal("penalized"),
	z.enum(["0", "1"]),
	z.literal("ref"),
	z.string(),
]);
/** A stream entry id: `<milliseconds>-<sequence>`, so it starts with the time the entry was added. */
const StreamEntryIdSchema = z.string().regex(/^\d+-\d+$/);
const StreamEntrySchema = z.tuple([StreamEntryIdSchema, StreamFieldsSchema]);
const DECIMAL_RADIX = 10;
/** Entries are parsed one by one: one written by an older version is skipped, never fatal. */
const RawStreamEntriesSchema = z.array(z.tuple([z.string(), z.array(z.string())]));
const ReferencedSubjectSchema = z.object({ policyName: z.string(), kind: SubjectKindSchema, id: z.string() });

/** A policy's subject, from a refusal's reference. */
export interface ReferencedSubject {
	readonly policyName: string;
	readonly subject: RateLimitSubject;
}

/**
 * An address or id with its identifying part hidden: `203.0.113.•`, `user:0193ab12•`.
 *
 * **How to use:** `maskSubject(subject)` in anything an operator reads.
 * **Where to use:** refusal listings and logs.
 * **Design:** pure function (privacy by design).
 */
export function maskSubject(subject: RateLimitSubject): string {
	if (subject.kind === "ip" && subject.id.includes(IPV4_SEPARATOR)) {
		return [...subject.id.split(IPV4_SEPARATOR).slice(0, -1), MASK].join(IPV4_SEPARATOR);
	}
	return `${subject.id.slice(0, VISIBLE_ID_CHARACTERS)}${MASK}`;
}

/** Where the log writes its lines. */
export interface RefusalLogLogger {
	warn(message: string, fields?: object): void;
}

/** What the refusal log is configured with. */
export interface RefusalLogOptions {
	/** A server secret the subject-reference key is derived from (never sent to a client). */
	readonly subjectRefSecret: string;
	/** The Redis key of a name (`rl:refusals`, `rl:ref:<ref>`), in the product's namespace. */
	readonly key: (name: string) => string;
}

/**
 * The recent refusals an operator can review (a capped Redis stream of masked subjects), with a day-long opaque
 * reference that resolves back to the real subject for an unblock.
 *
 * **How to use:** `new RateLimitRefusalLog(redis, { subjectRefSecret, key }, logger)`; the guard calls `record`, the
 * admin screen `recent` and `resolveSubject`.
 * **Where to use:** the rate-limit admin feature.
 * **Design:** Repository over a Redis stream; works (as a log line only) without Redis; the key builder is injected.
 */
export class RateLimitRefusalLog {
	private readonly _refKey: Buffer;
	private readonly _redis: Redis | null;
	private readonly _options: RefusalLogOptions;
	private readonly _logger: RefusalLogLogger;

	/**
	 * Derives the reference key from the server secret.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root.
	 * **Design:** constructor injection.
	 */
	public constructor(redis: Redis | null, options: RefusalLogOptions, logger: RefusalLogLogger) {
		this._redis = redis;
		this._options = options;
		this._logger = logger;
		this._refKey = createHmac("sha256", options.subjectRefSecret).update(SUBJECT_REF_PURPOSE).digest();
	}

	/**
	 * Logs one refusal and appends it to the stream. Never throws: a lost log entry must not turn a 429 into a 500.
	 *
	 * **How to use:** `await refusals.record({ policyName, subject, penalized })` after a refusal.
	 * **Where to use:** the throttler guard.
	 * **Design:** command method that degrades to a log line.
	 */
	public async record(refusal: RateLimitRefusal): Promise<void> {
		this._logger.warn(`rate_limit.refused policy=${refusal.policyName} subjectKind=${refusal.subject.kind} penalized=${String(refusal.penalized)}`);
		if (this._redis === null) {
			return;
		}
		const ref = this.subjectRef(refusal.policyName, refusal.subject);
		try {
			await this._redis.set(
				this.refKeyOf(ref),
				JSON.stringify({ policyName: refusal.policyName, kind: refusal.subject.kind, id: refusal.subject.id }),
				"EX",
				SUBJECT_REF_TTL_SECONDS,
			);
			await this._redis.xadd(
				this.streamKey(),
				"MAXLEN",
				"~",
				REFUSAL_STREAM_MAX_ENTRIES,
				"*",
				"policy",
				refusal.policyName,
				"kind",
				refusal.subject.kind,
				"subject",
				maskSubject(refusal.subject),
				"penalized",
				refusal.penalized ? "1" : "0",
				"ref",
				ref,
			);
		} catch (error) {
			this._logger.warn("rate_limit.refusal_log_unavailable", caughtErrorLogFields(CaughtValueSchema.safeParse(error).data));
		}
	}

	/**
	 * The newest refusals since `sinceEpochMs`, newest first, at most `limit`. Empty without Redis.
	 *
	 * **How to use:** `await refusals.recent(Date.now() - DAY_MS, 100)`.
	 * **Where to use:** the admin refusals list.
	 * **Design:** query method; malformed stream entries are skipped (zod-checked).
	 */
	public async recent(sinceEpochMs: number, limit: number): Promise<RecordedRefusal[]> {
		if (this._redis === null) {
			return [];
		}
		const raw = RawStreamEntriesSchema.parse(await this._redis.xrevrange(this.streamKey(), "+", String(sinceEpochMs), "COUNT", limit));
		return raw.flatMap((entry): RecordedRefusal[] => {
			const parsed = StreamEntrySchema.safeParse(entry);
			if (!parsed.success) {
				return [];
			}
			const [id, [, policyName, , subjectKind, , maskedSubject, , penalized, , subjectRef]] = parsed.data;
			// The validated id's leading digits are the milliseconds the entry was added at.
			return [{ policyName, subjectKind, maskedSubject, subjectRef, penalized: penalized === "1", atEpochMs: Number.parseInt(id, DECIMAL_RADIX) }];
		});
	}

	/**
	 * The policy and subject a refusal's reference names, while it lasts (a day); null once gone or unknown.
	 *
	 * **How to use:** `const target = await refusals.resolveSubject(ref); if (target) await limiter.liftPenalty(…)`.
	 * **Where to use:** the admin "unblock" action.
	 * **Design:** query method.
	 */
	public async resolveSubject(subjectRef: string): Promise<ReferencedSubject | null> {
		if (this._redis === null) {
			return null;
		}
		const stored = await this._redis.get(this.refKeyOf(subjectRef));
		if (stored === null) {
			return null;
		}
		const parsed = ReferencedSubjectSchema.safeParse(JSON.parse(stored));
		return parsed.success ? { policyName: parsed.data.policyName, subject: { kind: parsed.data.kind, id: parsed.data.id } } : null;
	}

	/**
	 * The same subject of the same policy always gets the same reference (the rows group by it).
	 *
	 * **How to use:** `refusals.subjectRef("login", subject)`.
	 * **Where to use:** grouping refusals without revealing the subject.
	 * **Design:** keyed HMAC (opaque, stable, not reversible without the store).
	 */
	public subjectRef(policyName: string, subject: RateLimitSubject): string {
		return createHmac("sha256", this._refKey).update(`${policyName}\n${subject.kind}\n${subject.id}`).digest("hex").slice(0, SUBJECT_REF_LENGTH);
	}

	/**
	 * The Redis key of one reference.
	 *
	 * **Design:** key helper.
	 */
	private refKeyOf(subjectRef: string): string {
		return this._options.key(`rl:ref:${subjectRef}`);
	}

	/**
	 * The Redis key of the refusal stream.
	 *
	 * **Design:** key helper.
	 */
	private streamKey(): string {
		return this._options.key("rl:refusals");
	}
}
