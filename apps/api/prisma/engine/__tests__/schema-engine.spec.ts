import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import {
	applyBaseModel,
	applyFragments,
	BASE_BLOCK_END,
	BASE_BLOCK_START,
	fragmentEnd,
	fragmentStart,
	MANAGED_BLOCK_END,
	MANAGED_BLOCK_START,
	SchemaEngineError,
} from "../schema-engine";

const BASE = `${BASE_BLOCK_START}
//   id        String  @id @default(uuid(7))
//   createdAt BigInt
//   isDeleted Boolean @default(false)
${BASE_BLOCK_END}`;

const SCHEMA_FILE: string = resolve(import.meta.dirname, "..", "..", "schema.prisma");

/** A model's body lines, trimmed (the formatter's alignment is not the engine's concern). */
function modelLines(schema: string, name: string): string[] {
	const start = schema.indexOf(`model ${name} {`);
	const end = schema.indexOf("\n}", start);
	return schema
		.slice(start, end)
		.split("\n")
		.slice(1)
		.map((line: string): string => line.trim().replace(/\s+/g, " "))
		.filter((line: string): boolean => line.length > 0);
}

/** Whitespace-insensitive, so `prisma format`'s alignment does not matter. */
function normalized(schema: string): string {
	return schema
		.split("\n")
		.map((line: string): string => line.trim().replace(/\s+/g, " "))
		.filter((line: string): boolean => line.length > 0)
		.join("\n");
}

describe("applyBaseModel", () => {
	it("writes the base fields into a managed block at the top of each model, before its own fields", () => {
		const schema = applyBaseModel(`${BASE}\n\n/// @extends BaseModel\nmodel Thing {\n  name String\n\n  @@index([name])\n}`);

		expect(modelLines(schema, "Thing")).toEqual([
			MANAGED_BLOCK_START,
			"id String @id @default(uuid(7))",
			"createdAt BigInt",
			"isDeleted Boolean @default(false)",
			MANAGED_BLOCK_END,
			"name String",
			"@@index([name])",
		]);
	});

	it("rewrites an existing managed block, so a base change reaches every model, and is idempotent", () => {
		const first = applyBaseModel(`${BASE}\n\n/// @extends BaseModel\nmodel Thing {\n  name String\n}`);
		const changedBase = first.replace("//   createdAt BigInt", "//   createdAt BigInt\n//   createdBy String?");
		const second = applyBaseModel(changedBase);

		expect(applyBaseModel(first)).toBe(first);
		expect(modelLines(second, "Thing")).toContain("createdBy String?");
		expect(modelLines(second, "Thing").filter((line: string): boolean => line === MANAGED_BLOCK_START)).toHaveLength(1);
	});

	it("lets a model override a base field by declaring it below the block", () => {
		const schema = applyBaseModel(`${BASE}\n\n/// @extends BaseModel\nmodel Region {\n  id Int @id @default(autoincrement())\n}`);

		expect(modelLines(schema, "Region").filter((line: string): boolean => line.startsWith("id "))).toEqual(["id Int @id @default(autoincrement())"]);
	});

	it("gives no base id to a model with its own primary key", () => {
		const schema = applyBaseModel(
			`${BASE}\n\n/// @extends BaseModel\nmodel Delivery {\n  deliveryId String @id\n}\n\n/// @extends BaseModel\nmodel Pair {\n  a String\n  b String\n\n  @@id([a, b])\n}`,
		);

		expect(modelLines(schema, "Delivery").some((line: string): boolean => line.startsWith("id "))).toBe(false);
		expect(modelLines(schema, "Pair").some((line: string): boolean => line.startsWith("id "))).toBe(false);
	});

	it("passes every other block and comment through untouched", () => {
		const enumBlock = 'enum Plan {\n  FREE\n  PRO @map("pro")\n}';
		const schema = applyBaseModel(`${BASE}\n\n${enumBlock}\n\n/// What it is.\n/// @extends BaseModel\nmodel Thing {\n  /// Its name.\n  name String\n}`);

		expect(schema).toContain(enumBlock);
		expect(schema).toContain("/// What it is.\n/// @extends BaseModel\nmodel Thing {");
		expect(modelLines(schema, "Thing")).toContain("/// Its name.");
	});

	it("refuses a model without the directive, another base, a duplicate name, a missing base and an unclosed block", () => {
		expect((): string => applyBaseModel(`${BASE}\n\nmodel Loose {\n  id String @id\n}`)).toThrow(SchemaEngineError);
		expect((): string => applyBaseModel(`${BASE}\n\n/// @extends Other\nmodel Thing {\n  name String\n}`)).toThrow(/@extends BaseModel/);
		expect((): string => applyBaseModel(`${BASE}\n\n/// @extends BaseModel\nmodel T {\n}\n\n/// @extends BaseModel\nmodel T {\n}`)).toThrow(/declared twice/);
		expect((): string => applyBaseModel("/// @extends BaseModel\nmodel T {\n}")).toThrow(/@base-model/);
		expect((): string => applyBaseModel(`${BASE}\n\n/// @extends BaseModel\nmodel T {\n  ${MANAGED_BLOCK_START}\n  name String\n}`)).toThrow(/never closed/);
		expect((): string => applyBaseModel(`${BASE_BLOCK_START}\n//   @@index([id])\n${BASE_BLOCK_END}`)).toThrow(/only declare fields/);
	});
});

describe("applyFragments (packages plan R4)", () => {
	const WEBHOOK = "@kit/webhook";
	const WEBHOOK_FRAGMENT = "/// @extends BaseModel\nmodel WebhookEndpoint {\n  url String\n}\n\nenum WebhookStatus {\n  ACTIVE\n  PAUSED\n}\n";
	const read =
		(fragments: Readonly<Record<string, string>>) =>
		(name: string): string =>
			fragments[name] ?? "";
	const withDirective = `${BASE}\n\n// @fragment ${WEBHOOK}\n\n/// @extends BaseModel\nmodel Thing {\n  name String\n}`;

	it("writes a package's models and enums below its directive, fenced, and the base model reaches them", () => {
		const schema = applyBaseModel(applyFragments(withDirective, read({ [WEBHOOK]: WEBHOOK_FRAGMENT })));

		expect(schema).toContain(`// @fragment ${WEBHOOK}\n${fragmentStart(WEBHOOK)}\n/// @extends BaseModel\nmodel WebhookEndpoint {`);
		expect(schema).toContain(`enum WebhookStatus {\n  ACTIVE\n  PAUSED\n}\n${fragmentEnd(WEBHOOK)}`);
		expect(modelLines(schema, "WebhookEndpoint")).toEqual([
			MANAGED_BLOCK_START,
			"id String @id @default(uuid(7))",
			"createdAt BigInt",
			"isDeleted Boolean @default(false)",
			MANAGED_BLOCK_END,
			"url String",
		]);
		expect(modelLines(schema, "Thing")).toContain("name String");
	});

	it("round-trips: running again changes nothing", () => {
		const reader = read({ [WEBHOOK]: WEBHOOK_FRAGMENT });
		const once = applyBaseModel(applyFragments(withDirective, reader));

		expect(applyBaseModel(applyFragments(once, reader))).toBe(once);
	});

	it("overwrites a hand edit inside the fence and takes a changed fragment, so `db:schema --check` sees the drift", () => {
		const reader = read({ [WEBHOOK]: WEBHOOK_FRAGMENT });
		const once = applyBaseModel(applyFragments(withDirective, reader));
		const handEdited = once.replace("  url String", "  url String\n  secret String");
		const changedFragment = read({ [WEBHOOK]: WEBHOOK_FRAGMENT.replace("  PAUSED\n", "  PAUSED\n  DISABLED\n") });

		expect(handEdited).not.toBe(once);
		expect(applyBaseModel(applyFragments(handEdited, reader))).toBe(once);
		expect(applyBaseModel(applyFragments(once, changedFragment))).toContain("  DISABLED\n");
	});

	it("leaves a schema without fragments as it was, and accepts a directive on the last line", () => {
		expect(applyFragments(BASE, read({}))).toBe(BASE);
		expect(applyFragments(`// @fragment ${WEBHOOK}`, read({ [WEBHOOK]: "enum A {\n  B\n}" }))).toBe(
			`// @fragment ${WEBHOOK}\n${fragmentStart(WEBHOOK)}\nenum A {\n  B\n}\n${fragmentEnd(WEBHOOK)}`,
		);
	});

	it("refuses an unclosed fence, a fence without its directive, a package included twice, an app-only block and a nested fragment", () => {
		expect((): string => applyFragments(`// @fragment ${WEBHOOK}\n${fragmentStart(WEBHOOK)}\nenum A {\n  B\n}`, read({ [WEBHOOK]: "" }))).toThrow(/never closed/);
		expect((): string => applyFragments(`${fragmentStart(WEBHOOK)}\n${fragmentEnd(WEBHOOK)}`, read({}))).toThrow(/no `\/\/ @fragment` directive/);
		expect((): string => applyFragments(`// @fragment ${WEBHOOK}\n// @fragment ${WEBHOOK}`, read({ [WEBHOOK]: "" }))).toThrow(/included twice/);
		expect((): string => applyFragments(`// @fragment ${WEBHOOK}`, read({ [WEBHOOK]: 'datasource db {\n  provider = "postgresql"\n}' }))).toThrow(
			/owns the generator and datasource/,
		);
		expect((): string => applyFragments(`// @fragment ${WEBHOOK}`, read({ [WEBHOOK]: "// @fragment @kit/other" }))).toThrow(/another fragment/);
		expect((): string => applyFragments(`// @fragment ${WEBHOOK}`, read({ [WEBHOOK]: fragmentEnd("@kit/other") }))).toThrow(/another fragment/);
	});
});

describe("the committed schema", () => {
	it("already carries the current base model in every model — run `pnpm db:schema` after editing it", () => {
		const schema = readFileSync(SCHEMA_FILE, "utf8");

		expect(normalized(applyBaseModel(schema))).toBe(normalized(schema));
	});

	it("declares no @map or @@map: tables and columns are named exactly like the models and fields", () => {
		expect(readFileSync(SCHEMA_FILE, "utf8")).not.toMatch(/@@?map\(/);
	});
});
