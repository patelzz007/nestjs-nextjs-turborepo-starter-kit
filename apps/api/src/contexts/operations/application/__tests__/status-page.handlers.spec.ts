import { epochMs, type CreateStatusIncidentInput } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { StatusIncidentNotFoundError, StatusIncidentResolvedError } from "../../domain/errors/operations.errors";
import { OpenStatusIncidentCommand, PostStatusIncidentUpdateCommand } from "../commands/status-page/status-page.commands";
import { OpenStatusIncidentHandler, PostStatusIncidentUpdateHandler } from "../commands/status-page/status-page.handlers";
import { CLOUD_SERVER_FACTS } from "../ports/cloud-server-facts.port";
import { DEPENDENCY_PROBES } from "../ports/dependency-probe.port";
import { PUBLIC_STATUS_READS } from "../ports/public-status-reads.port";
import { QUEUE_ADMIN } from "../ports/queue-admin.port";
import { RESTORE_DRILL, RESTORE_DRILL_QUEUE, RESTORE_DRILL_SERVICE } from "../ports/restore-drill.port";
import { FakeClock, superAdminActor } from "./fakes/operations.fakes";
import { OperationsStore } from "./fakes/operations-store.fakes";

const NOW = epochMs(Date.UTC(2026, 10, 1, 2, 0));
const STAFF_ID = "00000000-0000-4000-8000-000000000001";
const OPENING: CreateStatusIncidentInput = { title: "Emails are delayed", impact: "MINOR", components: ["background-jobs"], message: "We are looking into slow emails." };

describe("OpenStatusIncidentHandler", () => {
	it("opens an incident investigating, posted by the acting staff member", async () => {
		const store = new OperationsStore();

		const incident = await new OpenStatusIncidentHandler(store, new FakeClock(NOW)).execute(new OpenStatusIncidentCommand(superAdminActor(STAFF_ID), OPENING));

		expect(incident).toMatchObject({ title: "Emails are delayed", state: "INVESTIGATING", startedAt: NOW, openedByName: "Operator" });
		expect(store.statusIncidents.rows.get(incident.id)?.openedById).toBe(STAFF_ID);
		expect(store.operations).toEqual(["operations.status.write"]);
	});
});

describe("PostStatusIncidentUpdateHandler", () => {
	it("posts an update and moves the incident to its state", async () => {
		const store = new OperationsStore();
		const opened = await store.statusIncidents.open({ ...OPENING, openedById: STAFF_ID, at: NOW });

		const updated = await new PostStatusIncidentUpdateHandler(store, new FakeClock(NOW + 60_000)).execute(
			new PostStatusIncidentUpdateCommand(superAdminActor(STAFF_ID), opened.id, { state: "RESOLVED", message: "Emails are flowing again." }),
		);

		expect(updated).toMatchObject({ state: "RESOLVED", resolvedAt: NOW + 60_000 });
		expect(updated.updates.map((update) => update.message)).toEqual(["Emails are flowing again.", "We are looking into slow emails."]);
	});

	it("refuses an update to an unknown incident, and to one already resolved", async () => {
		const store = new OperationsStore();
		const post = new PostStatusIncidentUpdateHandler(store, new FakeClock(NOW));
		await expect(post.execute(new PostStatusIncidentUpdateCommand(superAdminActor(), "missing", { state: "MONITORING", message: "Watching it." }))).rejects.toBeInstanceOf(
			StatusIncidentNotFoundError,
		);

		const opened = await store.statusIncidents.open({ ...OPENING, openedById: STAFF_ID, at: NOW });
		await post.execute(new PostStatusIncidentUpdateCommand(superAdminActor(), opened.id, { state: "RESOLVED", message: "Fixed." }));
		await expect(post.execute(new PostStatusIncidentUpdateCommand(superAdminActor(), opened.id, { state: "MONITORING", message: "Watching it." }))).rejects.toBeInstanceOf(
			StatusIncidentResolvedError,
		);
	});
});

describe("operations port tokens", () => {
	it("are distinct injection tokens named after their ports", () => {
		const tokens = [CLOUD_SERVER_FACTS, DEPENDENCY_PROBES, PUBLIC_STATUS_READS, QUEUE_ADMIN, RESTORE_DRILL, RESTORE_DRILL_QUEUE, RESTORE_DRILL_SERVICE];

		expect(tokens.map((token) => token.description)).toEqual([
			"CLOUD_SERVER_FACTS",
			"DEPENDENCY_PROBES",
			"PUBLIC_STATUS_READS",
			"QUEUE_ADMIN",
			"RESTORE_DRILL",
			"RESTORE_DRILL_QUEUE",
			"RESTORE_DRILL_SERVICE",
		]);
		expect(new Set(tokens).size).toBe(tokens.length);
	});
});
