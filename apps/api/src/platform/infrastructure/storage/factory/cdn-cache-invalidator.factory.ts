import type { TypedConfigService } from "../../../../config/typed-config.service";
import { NoCdnCacheInvalidator, type CdnCacheInvalidator } from "@kit/storage";
import { CloudFrontCacheInvalidator, createCloudFrontClient } from "@kit/storage/s3";

/** The CloudFront distribution `checkStorageRules` guarantees whenever STORAGE_PROVIDER=s3. */
export function cloudFrontDistributionId(config: TypedConfigService): string {
	const distributionId: string | null = config.storage.cloudfrontDistributionId;
	if (distributionId === null) {
		throw new Error("STORAGE_CLOUDFRONT_DISTRIBUTION_ID is required when STORAGE_PROVIDER=s3 (checkStorageRules enforces this)");
	}
	return distributionId;
}

export function createCdnCacheInvalidator(config: TypedConfigService): CdnCacheInvalidator {
	switch (config.storage.provider) {
		case "s3":
			return new CloudFrontCacheInvalidator(createCloudFrontClient(), cloudFrontDistributionId(config));
		case "firebase":
		case "local":
			return new NoCdnCacheInvalidator();
	}
}
