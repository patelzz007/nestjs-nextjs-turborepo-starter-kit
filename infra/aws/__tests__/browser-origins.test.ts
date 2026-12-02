import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { StoragePlatformStack } from "../lib/storage-platform-stack.js";

/** CDK synthesis takes seconds per stack on a CI runner. */
const SYNTH_TIMEOUT_MS = 60_000;

const CorsBucketSchema = z.object({ Properties: z.object({ CorsConfiguration: z.object({ CorsRules: z.array(z.object({ AllowedOrigins: z.array(z.string()) })) }) }) });

/** The origins the browser-upload bucket allows (the one bucket with a CORS rule). */
function allowedOrigins(template: Template): string[] {
	const buckets = Object.values(template.findResources("AWS::S3::Bucket", { Properties: { CorsConfiguration: {} } }));
	return buckets.flatMap((bucket) => CorsBucketSchema.parse(bucket).Properties.CorsConfiguration.CorsRules.flatMap((rule) => rule.AllowedOrigins));
}

describe("StoragePlatformStack browser origins", () => {
	it(
		"allows the origins it is given, ahead of any in context",
		(): void => {
			const app = new App({ context: { browserOrigins: "https://context.test" } });
			const template = Template.fromStack(new StoragePlatformStack(app, "Explicit", { environmentName: "production", browserOrigins: ["https://app.example.com"] }));

			expect(allowedOrigins(template)).toEqual(["https://app.example.com"]);
		},
		SYNTH_TIMEOUT_MS,
	);

	it(
		"falls back to the context list when given none (or an empty list)",
		(): void => {
			const app = new App({ context: { browserOrigins: "https://web.example.com, https://admin.example.com" } });
			const template = Template.fromStack(new StoragePlatformStack(app, "FromContext", { environmentName: "production", browserOrigins: [] }));

			expect(allowedOrigins(template)).toEqual(["https://web.example.com", "https://admin.example.com"]);
		},
		SYNTH_TIMEOUT_MS,
	);

	it(
		"allows the three local apps when nothing is configured",
		(): void => {
			const template = Template.fromStack(new StoragePlatformStack(new App(), "Default", { environmentName: "development" }));

			expect(allowedOrigins(template)).toEqual(["http://localhost:3000", "http://localhost:3001", "http://localhost:3003"]);
		},
		SYNTH_TIMEOUT_MS,
	);
});

describe("the CDK app (bin/app.ts)", () => {
	let outdir = "";

	afterEach((): void => {
		vi.unstubAllEnvs();
		if (outdir !== "") {
			rmSync(outdir, { recursive: true, force: true });
		}
	});

	it.each([
		["unset", undefined],
		["exported but blank", " "],
	])(
		"synthesizes the development stack in the default region when the region and account are %s",
		async (_case: string, value: string | undefined): Promise<void> => {
			outdir = mkdtempSync(path.join(tmpdir(), "cdk-app-"));
			vi.stubEnv("CDK_OUTDIR", outdir);
			vi.stubEnv("CDK_DEFAULT_REGION", value);
			vi.stubEnv("CDK_DEFAULT_ACCOUNT", value);
			vi.stubEnv("CDK_CONTEXT_JSON", undefined);
			vi.resetModules();

			await import("../bin/app.js");

			const manifest = z
				.object({ artifacts: z.record(z.string(), z.object({ environment: z.string().optional() })) })
				.parse(JSON.parse(readFileSync(path.join(outdir, "manifest.json"), "utf8")));
			expect(readdirSync(outdir)).toContain("StoragePlatform-development.template.json");
			expect(manifest.artifacts["StoragePlatform-development"]?.environment).toBe("aws://unknown-account/ap-southeast-1");
		},
		SYNTH_TIMEOUT_MS,
	);

	it(
		"pins the stack to the account and region CDK was given",
		async (): Promise<void> => {
			outdir = mkdtempSync(path.join(tmpdir(), "cdk-app-"));
			vi.stubEnv("CDK_OUTDIR", outdir);
			vi.stubEnv("CDK_DEFAULT_REGION", "eu-west-1");
			vi.stubEnv("CDK_DEFAULT_ACCOUNT", "123456789012");
			vi.stubEnv("CDK_CONTEXT_JSON", JSON.stringify({ environment: "staging" }));
			vi.resetModules();

			await import("../bin/app.js");

			const manifest = z
				.object({ artifacts: z.record(z.string(), z.object({ environment: z.string().optional() })) })
				.parse(JSON.parse(readFileSync(path.join(outdir, "manifest.json"), "utf8")));
			expect(manifest.artifacts["StoragePlatform-staging"]?.environment).toBe("aws://123456789012/eu-west-1");
		},
		SYNTH_TIMEOUT_MS,
	);
});
