import type { NextConfig } from "next";

import { LEGACY_TENANT_REDIRECTS } from "./lib/navigation/legacy-tenant-redirects";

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
	redirects: async () => [...LEGACY_TENANT_REDIRECTS],
};

export default withBundleAnalyzer(nextConfig);
