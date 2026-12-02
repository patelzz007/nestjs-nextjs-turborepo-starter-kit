import { Prisma } from "@prisma/client";
import { AuditTrailListQuerySchema, type AuditTrailListQuery } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import {
	actorSearchSql,
	auditTrailMatchingSql,
	backgroundEntriesAreWholeGroups,
	backgroundEntryConditions,
	buildAuditTrailOrder,
	buildAuditTrailPageTimeline,
	buildAuditTrailTimeline,
	buildAuditTrailTimelineBranches,
	requestEntryConditions,
} from "../prisma-audit-trail.read-repository";
import { dataChangeGroupKey } from "../data-change-group-key";

const ACTOR_ID = "11111111-1111-4111-8111-111111111111";
const TENANT_ID = "33333333-3333-4333-8333-333333333333";
/** A sample count cap (the matching positions a capped total reads at most). */
const COUNT_CAP = 1001;

/** The query string as Fastify parses it. */
type RawQuery = Readonly<Record<string, string | Readonly<Record<string, Readonly<Record<string, string>>>>>>;

function query(input: RawQuery): AuditTrailListQuery {
	return AuditTrailListQuerySchema.parse(input);
}

/** PostgreSQL text with the numbered placeholders, whitespace collapsed — what the assertions read. */
function sqlText(fragment: { readonly text: string }): string {
	return fragment.text.replace(/\s+/g, " ").trim();
}

describe("requestEntryConditions", () => {
	it("is unconditional without filters", () => {
		expect(sqlText(requestEntryConditions(query({})))).toBe("TRUE");
	});

	it("binds every shared and request-only filter as a parameter, never as text", () => {
		const conditions = requestEntryConditions(query({ filter: { actorUserId: { eq: ACTOR_ID }, outcome: { eq: "FAILED" }, method: { eq: "DELETE" } } }));

		expect(sqlText(conditions)).toBe('a."actorUserId" = $1 AND a.outcome = $2::"AuditOutcome" AND a.method = $3');
		expect(conditions.values).toEqual([ACTOR_ID, "FAILED", "DELETE"]);
	});

	it("binds the tenant, correlation, time window and request-detail filters too", () => {
		const conditions = requestEntryConditions(
			query({
				filter: {
					tenantId: { eq: TENANT_ID },
					correlationId: { eq: "corr-1" },
					occurredAt: { gte: "1", lte: "2" },
					authMethod: { eq: "API_KEY" },
					deviceType: { eq: "MOBILE" },
					ipScope: { eq: "PUBLIC" },
				},
			}),
		);

		expect(sqlText(conditions)).toBe(
			'a."tenantId" = $1 AND a."correlationId" = $2 AND a."occurredAt" >= $3 AND a."occurredAt" <= $4 AND a."authMethod" = $5::"AuditAuthMethod" AND a."deviceType" = $6::"DeviceType" AND a."ipScope" = $7::"IpAddressScope"',
		);
	});

	it("keeps the requests that changed a given row", () => {
		const conditions = requestEntryConditions(query({ filter: { tableName: { eq: "User" }, rowId: { eq: ACTOR_ID } } }));

		expect(sqlText(conditions)).toBe('EXISTS (SELECT 1 FROM public."DataChangeLog" d WHERE d."correlationId" = a."correlationId" AND d."tableName" = $1 AND d."rowId" = $2)');
	});

	it("matches the search literally — LIKE wildcards in it are escaped", () => {
		expect(requestEntryConditions(query({ search: "50%_off" })).values).toEqual(["%50\\%\\_off%", "%50\\%\\_off%", "50%_off", "50%_off", "%50\\%\\_off%", "%50\\%\\_off%"]);
	});

	it("finds a request by who made it: their user id, or part of their email or name", () => {
		const conditions = requestEntryConditions(query({ search: "alice@example" }));

		expect(sqlText(conditions)).toContain('a."actorUserId" = $4 OR a."actorUserId" IN (SELECT u.id FROM public."User" u WHERE u.email ILIKE $5 OR u."fullName" ILIKE $6)');
		expect(conditions.values).toEqual(["%alice@example%", "%alice@example%", "alice@example", "alice@example", "%alice@example%", "%alice@example%"]);
	});

	it("excludes every request when the query asks for background entries", () => {
		expect(sqlText(requestEntryConditions(query({ filter: { kind: { eq: "BACKGROUND" } } })))).toBe("FALSE");
		expect(sqlText(requestEntryConditions(query({ filter: { actorKind: { eq: "UNATTRIBUTED" } } })))).toBe("FALSE");
	});
});

describe("backgroundEntryConditions", () => {
	it("only ever takes changes no HTTP request made", () => {
		expect(sqlText(backgroundEntryConditions(query({}))?.rows ?? { text: "" })).toBe(
			'NOT EXISTS (SELECT 1 FROM public."AuditLog" a WHERE a."correlationId" = d."correlationId")',
		);
	});

	it("keeps a job whole when any of its changes touched the row (HAVING, not WHERE)", () => {
		const conditions = backgroundEntryConditions(query({ filter: { tableName: { eq: "User" }, actorKind: { eq: "SYSTEM" } } }));

		expect(sqlText(conditions?.rows ?? { text: "" })).toContain('d."actorKind" = $1::"DataChangeActorKind"');
		expect(sqlText(conditions?.groups ?? { text: "" })).toBe('bool_or(d."tableName" = $1)');
	});

	it("binds the actor, tenant, correlation and time window of the changes, and the row a job changed", () => {
		const conditions = backgroundEntryConditions(
			query({
				filter: { actorUserId: { eq: ACTOR_ID }, tenantId: { eq: TENANT_ID }, correlationId: { eq: "corr-1" }, occurredAt: { gte: "1", lte: "2" }, rowId: { eq: ACTOR_ID } },
			}),
		);

		expect(sqlText(conditions?.rows ?? { text: "" })).toContain(
			'd."actorUserId" = $1 AND d."tenantId" = $2 AND d."correlationId" = $3 AND d."occurredAt" >= $4 AND d."occurredAt" <= $5',
		);
		expect(sqlText(conditions?.groups ?? { text: "" })).toBe('bool_or(d."rowId" = $1)');
	});

	it("is absent when the query asks for requests, or filters by something only requests have", () => {
		expect(backgroundEntryConditions(query({ filter: { kind: { eq: "REQUEST" } } }))).toBeNull();
		expect(backgroundEntryConditions(query({ filter: { deviceType: { eq: "MOBILE" } } }))).toBeNull();
	});
});

describe("buildAuditTrailTimeline", () => {
	it("reads whole groups from their index when nothing narrows them, never aggregating every change", () => {
		const timeline = sqlText(buildAuditTrailTimeline(query({})));

		expect(timeline).toContain('FROM public."AuditLog" a WHERE TRUE UNION ALL SELECT \'BACKGROUND\'::text AS kind, g."firstChangeId"::text AS id');
		expect(timeline).toContain('FROM public."DataChangeGroup" g WHERE NOT EXISTS (SELECT 1 FROM public."AuditLog" a WHERE a."correlationId" = g."correlationId")');
		expect(timeline).not.toContain("DataChangeLog");
	});

	it("unions the requests with the grouped background changes when a condition narrows them", () => {
		const timeline = sqlText(buildAuditTrailTimeline(query({ filter: { actorKind: { eq: "SYSTEM" } } })));

		expect(timeline).toContain("UNION ALL SELECT 'BACKGROUND'::text AS kind");
		expect(timeline).toMatch(/GROUP BY COALESCE\(d\."correlationId", \$\d+ \|\| d\."transactionId"::text\)/u);
		expect(timeline).not.toContain("DataChangeGroup");
	});

	it("is the requests alone when background entries are excluded", () => {
		expect(sqlText(buildAuditTrailTimeline(query({ filter: { kind: { eq: "REQUEST" } } })))).not.toContain("UNION ALL");
	});
});

describe("buildAuditTrailPageTimeline", () => {
	it("filters, orders and cuts every branch to the page's end on its own, so each reads in index order", () => {
		const branches = buildAuditTrailTimelineBranches(query({}));
		const page = sqlText(
			buildAuditTrailPageTimeline(branches, { where: Prisma.sql`t."occurredAt" < ${1}`, orderBy: [Prisma.sql`t."occurredAt" DESC`, Prisma.sql`t.id DESC`], limit: 50 }),
		);

		expect(branches).toHaveLength(2);
		expect(page.match(/\(SELECT t\.kind, t\.id, t\."occurredAt" FROM \(SELECT '(REQUEST|BACKGROUND)'::text/gu)).toHaveLength(2);
		expect(page.match(/WHERE t\."occurredAt" < \$\d+ ORDER BY t\."occurredAt" DESC, t\.id DESC LIMIT \$\d+\)/gu)).toHaveLength(2);
		expect(page).toContain(") UNION ALL (");
	});

	it("is one cut branch when background entries are excluded", () => {
		const branches = buildAuditTrailTimelineBranches(query({ filter: { kind: { eq: "REQUEST" } } }));
		expect(sqlText(buildAuditTrailPageTimeline(branches, { where: Prisma.sql`TRUE`, orderBy: [Prisma.sql`t.id DESC`], limit: 25 }))).not.toContain("UNION ALL");
	});
});

describe("backgroundEntriesAreWholeGroups", () => {
	it("is true only without any condition on the background rows or groups", () => {
		expect(backgroundEntriesAreWholeGroups(query({}))).toBe(true);
		expect(backgroundEntriesAreWholeGroups(query({ filter: { kind: { eq: "BACKGROUND" } } }))).toBe(true);
	});

	it("is false for every condition the group index cannot answer exactly", () => {
		const narrowed: readonly RawQuery[] = [
			{ search: "Region" },
			{ filter: { actorUserId: { eq: ACTOR_ID } } },
			{ filter: { tenantId: { eq: ACTOR_ID } } },
			{ filter: { correlationId: { eq: "req-1" } } },
			{ filter: { occurredAt: { gte: "1700000000000" } } },
			{ filter: { actorKind: { eq: "SYSTEM" } } },
			{ filter: { tableName: { eq: "Region" } } },
			{ filter: { rowId: { eq: "1" } } },
		];
		for (const input of narrowed) {
			expect(backgroundEntriesAreWholeGroups(query(input)), JSON.stringify(input)).toBe(false);
		}
	});
});

describe("auditTrailMatchingSql", () => {
	it("takes every matching position, or stops at the cap", () => {
		const timeline = Prisma.sql`SELECT 1`;

		expect(sqlText(auditTrailMatchingSql(timeline, Prisma.sql`TRUE`, undefined))).toBe("SELECT 1 FROM (SELECT 1) t WHERE TRUE");
		expect(sqlText(auditTrailMatchingSql(timeline, Prisma.sql`TRUE`, COUNT_CAP))).toBe("SELECT 1 FROM (SELECT 1) t WHERE TRUE LIMIT $1");
	});
});

describe("buildAuditTrailOrder", () => {
	it("defaults to newest first with the entry id as tie-breaker, and sorts oldest first on request", () => {
		expect(buildAuditTrailOrder(query({})).orderBy.map(sqlText)).toEqual(['t."occurredAt" DESC', "t.id DESC"]);
		expect(buildAuditTrailOrder(query({ sort: "occurredAt" })).orderBy.map(sqlText)).toEqual(['t."occurredAt" ASC', "t.id ASC"]);
	});
});

describe("dataChangeGroupKey", () => {
	it("groups by correlation id, else by database transaction", () => {
		expect(dataChangeGroupKey({ correlationId: "job-1", transactionId: BigInt(5) })).toBe("job-1");
		expect(dataChangeGroupKey({ correlationId: null, transactionId: BigInt(5) })).toBe("tx:5");
	});
});

describe("actorSearchSql", () => {
	it("matches the actor id exactly and an email or name by part, with LIKE wildcards taken literally", () => {
		const fragment = actorSearchSql(Prisma.sql`d."actorUserId"`, "a_b");
		expect(fragment.values).toEqual(["a_b", "%a\\_b%", "%a\\_b%"]);
	});
});

describe("backgroundEntryConditions search", () => {
	it("keeps a job whole when any of its changes was made by the person searched for", () => {
		const conditions = backgroundEntryConditions(query({ search: ACTOR_ID }));

		expect(sqlText(conditions?.groups ?? { text: "" })).toContain('d."actorUserId" IN (SELECT u.id FROM public."User" u WHERE u.email ILIKE');
	});
});
