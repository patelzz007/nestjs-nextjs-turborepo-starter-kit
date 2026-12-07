import { describe, expect, it } from "vitest";

import * as firebase from "../firebase";
import * as kit from "../index";
import * as s3 from "../s3";
import * as sharp from "../sharp";

describe("the package entries", () => {
	it("expose the ports and helpers at the root, and each provider in its own entry", () => {
		expect(kit.NoMalwareScanner).toBeTypeOf("function");
		expect(kit.PUBLIC_ASSET_CACHE_CONTROL).toBe("public, max-age=86400");
		expect(s3.S3ObjectStorageAdapter).toBeTypeOf("function");
		expect(firebase.FirebaseObjectStorageAdapter).toBeTypeOf("function");
		expect(sharp.SharpImageProcessor).toBeTypeOf("function");
	});
});
