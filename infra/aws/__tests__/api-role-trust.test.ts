import { App } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import { describe, expect, it } from "vitest";

import { type ApiRoleTrust, apiRoleTrustPrincipal, InvalidApiRoleTrustError, parseApiRoleTrust, readApiRoleTrust } from "../lib/api-role-trust.js";
import { readContextString, readContextStringList } from "../lib/cdk-context.util.js";

const ACCOUNT = "123456789012";
const OIDC_PROVIDER_ARN = "arn:aws:iam::123456789012:oidc-provider/oidc.eks.ap-southeast-1.amazonaws.com/id/EXAMPLE";

describe("parseApiRoleTrust", () => {
	it("accepts each runtime with exactly what it needs", () => {
		expect(parseApiRoleTrust({ kind: "ecs-task" })).toEqual({ kind: "ecs-task" });
		expect(parseApiRoleTrust({ kind: "ec2-instance" })).toEqual({ kind: "ec2-instance" });
		expect(parseApiRoleTrust({ kind: "eks-irsa", oidcProviderArn: OIDC_PROVIDER_ARN, serviceAccount: "platform:storage-api" })).toMatchObject({ kind: "eks-irsa" });
		expect(parseApiRoleTrust({ kind: "aws-role", roleArn: "arn:aws-us-gov:iam::210987654321:role/api" })).toMatchObject({ kind: "aws-role" });
	});

	it("reports every problem of an incomplete trust at once", () => {
		expect(() => parseApiRoleTrust({ kind: "eks-irsa", oidcProviderArn: "arn:aws:iam::1:oidc-provider/x", serviceAccount: "Bad:Name" })).toThrow(
			/apiTrustOidcProviderArn must be.*; apiTrustServiceAccount must be/u,
		);
	});
});

describe("readApiRoleTrust", () => {
	it("defaults to the ECS task role when no trust is configured", () => {
		expect(readApiRoleTrust(new App().node)).toEqual({ kind: "ecs-task" });
	});

	it("reads the trust and its details from CDK context", () => {
		const app = new App({ context: { apiTrust: "aws-role", apiTrustRoleArn: "arn:aws:iam::210987654321:role/api" } });

		expect(readApiRoleTrust(app.node)).toEqual({ kind: "aws-role", roleArn: "arn:aws:iam::210987654321:role/api" });
	});
});

describe("apiRoleTrustPrincipal", () => {
	it("pins the service principals to this account (confused deputy)", () => {
		const ecs = apiRoleTrustPrincipal({ kind: "ecs-task" }, ACCOUNT);
		const ec2 = apiRoleTrustPrincipal({ kind: "ec2-instance" }, ACCOUNT);

		expect(ecs).toBeInstanceOf(iam.ServicePrincipal);
		expect(ec2).toBeInstanceOf(iam.ServicePrincipal);
		expect(ecs.policyFragment.conditions).toEqual({ StringEquals: { "aws:SourceAccount": ACCOUNT } });
		expect(JSON.stringify(ec2.policyFragment.principalJson)).toContain("ec2.amazonaws.com");
		expect(ec2.policyFragment.conditions).toEqual({ StringEquals: { "aws:SourceAccount": ACCOUNT } });
	});

	it("trusts an existing role by its ARN", () => {
		expect(apiRoleTrustPrincipal({ kind: "aws-role", roleArn: "arn:aws:iam::210987654321:role/api" }, ACCOUNT)).toBeInstanceOf(iam.ArnPrincipal);
	});

	it.each<[string, ApiRoleTrust, string]>([
		["an OIDC provider ARN without an issuer", { kind: "eks-irsa", oidcProviderArn: "arn:aws:iam::123456789012:user/x", serviceAccount: "platform:api" }, "has no issuer"],
		["a service account without a namespace", { kind: "eks-irsa", oidcProviderArn: OIDC_PROVIDER_ARN, serviceAccount: "api" }, "<namespace>:<service-account>"],
	])("refuses %s even when handed a trust that skipped validation", (_case, trust, message) => {
		expect(() => apiRoleTrustPrincipal(trust, ACCOUNT)).toThrow(InvalidApiRoleTrustError);
		expect(() => apiRoleTrustPrincipal(trust, ACCOUNT)).toThrow(message);
	});
});

describe("CDK context readers", () => {
	it("reads a string, and nothing for a missing or non-string value", () => {
		const app = new App({ context: { environment: "staging", replicas: 3 } });

		expect(readContextString(app.node, "environment")).toBe("staging");
		expect(readContextString(app.node, "replicas")).toBeUndefined();
		expect(readContextString(app.node, "missing")).toBeUndefined();
	});

	it("splits a comma list, trimming and dropping empty entries", () => {
		const app = new App({ context: { browserOrigins: " https://a.test ,, https://b.test ,", empty: "" } });

		expect(readContextStringList(app.node, "browserOrigins")).toEqual(["https://a.test", "https://b.test"]);
		expect(readContextStringList(app.node, "empty")).toEqual([]);
		expect(readContextStringList(app.node, "missing")).toEqual([]);
	});
});
