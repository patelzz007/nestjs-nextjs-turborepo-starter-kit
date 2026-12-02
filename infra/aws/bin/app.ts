#!/usr/bin/env node
import * as cdk from "aws-cdk-lib";

import { readContextString } from "../lib/cdk-context.util.js";
import { StoragePlatformStack } from "../lib/storage-platform-stack.js";

const DEFAULT_REGION = "ap-southeast-1";

/** An environment variable's value, or undefined when it is unset OR blank (`export CDK_DEFAULT_REGION=`). */
function envValue(name: string): string | undefined {
	const value = process.env[name]?.trim();
	return value === undefined || value === "" ? undefined : value;
}

const app = new cdk.App();

const environmentName = readContextString(app.node, "environment") ?? "development";
// A blank variable used to count as set: synthesis then failed with "Unable to parse environment specification aws:///".
const region: string = envValue("CDK_DEFAULT_REGION") ?? DEFAULT_REGION;
const account: string | undefined = envValue("CDK_DEFAULT_ACCOUNT");

new StoragePlatformStack(app, `StoragePlatform-${environmentName}`, {
	env: account !== undefined ? { account, region } : { region },
	environmentName,
	description: `Private/public S3 buckets, CloudFront and the API IAM role for ${environmentName}`,
});

app.synth();
