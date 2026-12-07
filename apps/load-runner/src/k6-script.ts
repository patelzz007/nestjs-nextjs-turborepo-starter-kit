// ============================================
// k6-script.ts — the JavaScript k6 runs (it executes in k6's own engine, not in Node)
// ============================================
// Kept as a string so it ships inside the runner; the runner writes it next to the run's config.
// Every request is tagged with its scenario step (`step`), which is how the runner breaks the run's
// latency down step by step, and carries the run's traffic key (its own rate-limit bucket).

/**
 * zod's ES module entry on this machine, as a `file://` URL k6 can import (k6 v2 runs zod v4 unchanged, checked
 * 2026-12-05). The runner's own `zod` dependency, so the script and the runner validate with the same version.
 */
export const ZOD_MODULE_URL: string = import.meta.resolve("zod");

/**
 * The k6 script. It reads the run from `__ENV.LOAD_TEST_CONFIG` (see `k6-config.ts`) and validates the API's answers
 * with zod (plan item A-02: the repository's no-`typeof` / no-`Array.isArray` rule holds inside k6 too).
 *
 * **How to use:** `deps.prepare(k6Script(), config)`; pass another `zodModuleUrl` only in tests.
 * **Where to use:** the load runner, once per run.
 * **Design:** a template (SRP — the script's text only); the zod location is injected (DIP), defaulting to the
 * runner's own copy.
 */
export function k6Script(zodModuleUrl: string = ZOD_MODULE_URL): string {
	return `import { z } from ${JSON.stringify(zodModuleUrl)};\n${K6_SCRIPT_BODY}`;
}

/** Everything after the zod import: k6's own modules, the options and the virtual users' work. */
const K6_SCRIPT_BODY: string = String.raw`
import http from "k6/http";
import exec from "k6/execution";

const config = JSON.parse(open(__ENV.LOAD_TEST_CONFIG));
const api = config.baseUrl + config.apiPrefix;

export const options = {
	discardResponseBodies: false,
	// A virtual user signs in once and stays signed in (signedIn below), as a person does: k6 would
	// otherwise empty its cookie jar before every iteration, and every request after the first
	// iteration would go out without the session cookies (401) while signedIn still said yes.
	noCookiesReset: true,
	summaryTrendStats: ["p(50)"],
	scenarios: {
		load: {
			executor: "ramping-arrival-rate",
			startRate: 0,
			timeUnit: "1s",
			preAllocatedVUs: config.virtualUsers,
			maxVUs: config.virtualUsers,
			stages: config.stages.map((stage) => ({ duration: stage.durationSeconds + "s", target: stage.target })),
		},
	},
};

const ok = http.expectedStatuses({ min: 200, max: 399 });
// A claim the customer already holds answers 409: an expected outcome, not a failure.
const claimOk = http.expectedStatuses({ min: 200, max: 399 }, 409);
const signedIn = { customer: false, staff: false };
let rewardIds = [];
let tenantRewardIds = [];

function headers(client) {
	const isMerchant = client === "merchant";
	return {
		"Content-Type": "application/json",
		"X-Mutation-Intent": "same-origin",
		Origin: isMerchant ? config.origins.merchant : config.origins.web,
		"X-Load-Test-Key": config.trafficKey,
		...(isMerchant ? { "X-Client-Type": "merchant" } : {}),
	};
}

function call(step, method, path, body, client, expected) {
	return http.request(method, api + path, body === null ? null : JSON.stringify(body), {
		headers: headers(client),
		tags: { step },
		responseCallback: expected || ok,
	});
}

function pick(list) {
	return list.length === 0 ? null : list[Math.floor(Math.random() * list.length)];
}

// A list answer is either { data: [...] } or { data: { items: [...] } }; an entry without a string id is skipped.
const IdEntrySchema = z.object({ id: z.string() }).nullable().catch(null);
const IdListSchema = z.object({ data: z.union([z.array(IdEntrySchema), z.object({ items: z.array(IdEntrySchema) })]) });

function idsOf(response) {
	let body = null;
	try {
		body = response.json();
	} catch (error) {
		return [];
	}
	const parsed = IdListSchema.safeParse(body);
	if (!parsed.success) {
		return [];
	}
	const entries = "items" in parsed.data.data ? parsed.data.data.items : parsed.data.data;
	return entries.filter((entry) => entry !== null).map((entry) => entry.id);
}

function customer() {
	return config.customers[(exec.vu.idInTest - 1) % config.customers.length];
}

// Virtual user n signs in once as staff account (n - 1) % staff. The API hands out
// ceil(virtualUsers / MAX_ACTIVE_SESSIONS_PER_USER) accounts (loadTestStaffCount), so with at most
// virtualUsers virtual users (maxVUs) no account is asked for more sessions than a user may keep.
function staffMember() {
	return config.staff[(exec.vu.idInTest - 1) % config.staff.length];
}

function signIn(kind, force) {
	if (signedIn[kind] && !force) {
		return;
	}
	const user = kind === "staff" ? staffMember() : customer();
	const response = call("login", "POST", "/auth/login", { email: user.email, password: user.password }, kind === "staff" ? "merchant" : "web");
	signedIn[kind] = response.status >= 200 && response.status < 300;
}

const tenant = "/tenants/" + config.tenantSlug;

const scenarios = {
	"sign-in": () => {
		signIn("customer", true);
		call("session", "GET", "/auth/me", null, "web");
	},
	"browse-marketplace": () => {
		signIn("customer", false);
		rewardIds = idsOf(call("marketplace", "GET", "/rewards", null, "web"));
		call("marketplace-page-2", "GET", "/rewards?page=2", null, "web");
		const id = pick(rewardIds);
		if (id !== null) {
			call("reward", "GET", "/rewards/" + id, null, "web");
		}
	},
	"claim-reward": () => {
		signIn("customer", false);
		if (rewardIds.length === 0) {
			rewardIds = idsOf(call("reward", "GET", "/rewards", null, "web"));
		}
		const id = pick(rewardIds);
		if (id !== null) {
			call("claim", "POST", "/claims", { rewardId: id, phone: customer().phone }, "web", claimOk);
		}
		call("my-claims", "GET", "/claims", null, "web");
	},
	"merchant-dashboard": () => {
		signIn("staff", false);
		call("tenant-context", "GET", tenant + "/context", null, "merchant");
		tenantRewardIds = idsOf(call("rewards", "GET", tenant + "/rewards", null, "merchant"));
		call("analytics", "GET", tenant + "/analytics", null, "merchant");
	},
	"merchant-rewards": () => {
		signIn("staff", false);
		tenantRewardIds = idsOf(call("tenant-rewards", "GET", tenant + "/rewards", null, "merchant"));
		const id = pick(tenantRewardIds);
		if (id !== null) {
			call("tenant-reward", "GET", tenant + "/rewards/" + id, null, "merchant");
		}
	},
};

const totalWeight = config.scenarios.reduce((sum, entry) => sum + entry.weight, 0);

function chooseScenario() {
	let roll = Math.random() * totalWeight;
	for (const entry of config.scenarios) {
		roll -= entry.weight;
		if (roll < 0) {
			return entry.scenario;
		}
	}
	return config.scenarios[config.scenarios.length - 1].scenario;
}

export default function () {
	if (config.endpoint !== null) {
		signIn("customer", false);
		call("GET " + config.endpoint, "GET", config.endpoint, null, "web");
		return;
	}
	scenarios[chooseScenario()]();
}
`;
