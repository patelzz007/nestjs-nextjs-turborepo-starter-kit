import type { NextConfig } from "next";

import { LEGACY_REDIRECTS } from "./lib/legacy-redirects";
const withBundleAnalyzer = require("@next/bundle-analyzer")({
	enabled: process.env.ANALYZE === "true",
});

const nextConfig: NextConfig = {
	typedRoutes: true,
	transpilePackages: [
		"@workspace/api-client",
		"@workspace/client",
		"@workspace/ui",
		"@workspace/ui-kit-logic",
		"@workspace/shared",
		"@workspace/demo-accounts",
		"@kit/cache",
		"@kit/core",
		"@kit/health",
		"@kit/http",
		"@kit/rate-limit",
		"@kit/tenancy",
		"@kit/idempotency",
		"@kit/storage",
		"@kit/audit",
		"@kit/privacy",
		"@kit/push",
		"@kit/api-client",
		"@kit/passkeys",
		"@kit/webhook",
		"@kit/feature-flag",
		"@kit/authorization",
	],
	redirects: () => Promise.resolve([...LEGACY_REDIRECTS]),
};

export default withBundleAnalyzer(nextConfig);
