// The cross-field rules of the context inputs that no other test reaches, and the guards for values the
// types rule out (stored data read without parsing).
import { describe, expect, it } from "vitest";
import { z } from "zod";

import { getAllPermissionNames, getPermissionDefinitions, toPermissionRegistryName } from "../contexts/authorization/schemas/permissions-registry";
import { describeImageDimensionProblem, type ImageDimensionProblem } from "../contexts/files/schemas/storage";
import { ChangePasswordSchema } from "../contexts/identity/schemas/change-password";
import { CookieResultSchema } from "../contexts/identity/schemas/cookies";
import { KanbanStepListSchema } from "../contexts/kanban/schemas/kanban";
import { CreateStatusIncidentSchema } from "../contexts/operations/schemas/status-page";
import { UpdateCitySchema } from "../contexts/reference-data/schemas/geo-city";
import { UpdateCountrySchema } from "../contexts/reference-data/schemas/geo-country";
import { UpdateRegionSchema } from "../contexts/reference-data/schemas/geo-region";
import { UpdateStateSchema } from "../contexts/reference-data/schemas/geo-state";
import { UpdateSubregionSchema } from "../contexts/reference-data/schemas/geo-subregion";

const STEP_ID = "7f1c2a9e-3b4d-4e5f-8a6b-1c2d3e4f5a6b";

describe("ChangePasswordSchema", () => {
	const change = { currentPassword: "Old-pass-1", newPassword: "New-pass-1", confirmPassword: "New-pass-1" };

	it("needs the confirmation to match, and a new password different from the current one", () => {
		expect(ChangePasswordSchema.safeParse(change).success).toBe(true);
		expect(ChangePasswordSchema.safeParse({ ...change, confirmPassword: "Other-pass-1" }).success).toBe(false);
		expect(ChangePasswordSchema.safeParse({ ...change, currentPassword: "New-pass-1" }).success).toBe(false);
	});
});

describe("CookieResultSchema", () => {
	it("carries an Error instance and nothing else as the error", () => {
		expect(CookieResultSchema.safeParse({ success: false, error: new Error("blocked") }).success).toBe(true);
		expect(CookieResultSchema.safeParse({ success: false, error: "blocked" }).success).toBe(false);
	});
});

describe("KanbanStepListSchema", () => {
	it("refuses a stored step listed twice", () => {
		const step = { id: STEP_ID, title: "Step", depth: 0, isDone: false, assigneeId: null };
		expect(KanbanStepListSchema.safeParse([step]).success).toBe(true);
		expect(KanbanStepListSchema.safeParse([step, step]).success).toBe(false);
	});
});

describe("CreateStatusIncidentSchema", () => {
	it("lists each affected part once", () => {
		const incident = { title: "API slow", impact: "MINOR", components: ["api"], message: "Looking into slow answers." };
		expect(CreateStatusIncidentSchema.safeParse(incident).success).toBe(true);
		expect(CreateStatusIncidentSchema.safeParse({ ...incident, components: ["api", "api"] }).success).toBe(false);
	});
});

describe("reference-data updates", () => {
	it("need at least one field", () => {
		for (const schema of [UpdateCitySchema, UpdateCountrySchema, UpdateRegionSchema, UpdateStateSchema, UpdateSubregionSchema]) {
			expect(schema.safeParse({}).success).toBe(false);
			expect(schema.safeParse({ name: "Renamed" }).success).toBe(true);
		}
	});
});

describe("describeImageDimensionProblem, unknown problem", () => {
	it("refuses a problem the type doesn't know", () => {
		const unknownProblem = z.custom<ImageDimensionProblem>(() => true).parse("too_blurry");
		expect(() => describeImageDimensionProblem(unknownProblem, { aspectWidth: 1, aspectHeight: 1, minWidth: 1, minHeight: 1, variants: [] })).toThrow();
	});
});

describe("permission registry", () => {
	it("names every definition, suffixing a non-global scope", () => {
		expect(getAllPermissionNames()).toHaveLength(getPermissionDefinitions().length);
		expect(toPermissionRegistryName("READ", "LOCATION", "LOCATION")).toBe("location.read.location");
		expect(toPermissionRegistryName("READ", "LOCATION")).toBe("location.read");
	});
});
