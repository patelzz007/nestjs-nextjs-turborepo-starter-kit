import { beforeEach, describe, expect, it, vi } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { ValidationError } from "../../../../../platform/application/errors/app-error";
import type { BindableFile, FileBindingRequest } from "../../../../files/public-api";
import { PrismaBroadcastImageFiles } from "../prisma-broadcast-image-files";
import { BroadcastImageUseScopeFactory, PrismaBroadcastImageUses } from "../prisma-broadcast-image-uses";

const TENANT = "33333333-3333-4333-8333-333333333333";
const READY = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const PENDING = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function bindable(id: string, status: BindableFile["status"]): BindableFile {
	return { id, category: "BROADCAST_IMAGE", status, tenantId: TENANT, uploadedById: "u-1", originalName: "menu.png", mimeType: "image/png" };
}

describe("PrismaBroadcastImageFiles", () => {
	const prisma = new RecordingPrisma();
	const lockForBinding = vi.fn<(request: FileBindingRequest) => Promise<readonly BindableFile[]>>();
	const files = new PrismaBroadcastImageFiles(prisma.client, { lockForBinding }, (stored: string | null): string | null =>
		stored === null ? null : `https://cdn.example.com${stored}`,
	);

	beforeEach(() => {
		prisma.reset();
		lockForBinding.mockReset().mockResolvedValue([bindable(READY, "READY")]);
	});

	it("locks nothing for a message without pictures", async () => {
		await files.lockUsable({ kind: "tenant", tenantId: TENANT }, []);

		expect(lockForBinding).not.toHaveBeenCalled();
	});

	it("locks a tenant's and the platform's ready pictures in their own category", async () => {
		await files.lockUsable({ kind: "tenant", tenantId: TENANT }, [READY]);
		await files.lockUsable({ kind: "platform" }, [READY]);

		expect(lockForBinding.mock.calls).toEqual([
			[{ category: "BROADCAST_IMAGE", tenantId: TENANT, uploadedById: null, fileIds: [READY] }],
			[{ category: "PLATFORM_BROADCAST_IMAGE", tenantId: null, uploadedById: null, fileIds: [READY] }],
		]);
	});

	it("refuses a picture that is missing or not ready, naming it", async () => {
		lockForBinding.mockResolvedValue([bindable(READY, "READY"), bindable(PENDING, "PENDING")]);

		const refusal = files.lockUsable({ kind: "tenant", tenantId: TENANT }, [READY, PENDING, "missing"]);

		await expect(refusal).rejects.toBeInstanceOf(ValidationError);
		await expect(refusal).rejects.toMatchObject({ details: { fileIds: [PENDING, "missing"] } });
	});

	it("addresses each picture by its largest rendition, else its own public copy, leaving out one without either", async () => {
		prisma.answer("storedFile.findMany", [
			{
				id: "with-renditions",
				publicPath: "/files/original.png",
				variants: [
					{ width: 320, publicPath: "/files/small.png" },
					{ width: 1280, publicPath: "/files/large.png" },
				],
			},
			{ id: "own-copy", publicPath: "/files/own.png", variants: [] },
			{ id: "private", publicPath: null, variants: [] },
		]);

		const sources = await files.sources(["with-renditions", "own-copy", "private"]);

		expect(sources).toEqual(
			new Map([
				["with-renditions", "https://cdn.example.com/files/large.png"],
				["own-copy", "https://cdn.example.com/files/own.png"],
			]),
		);
		expect(prisma.argsOf("storedFile.findMany")).toMatchObject([
			{
				where: {
					id: { in: ["with-renditions", "own-copy", "private"] },
					isDeleted: false,
					status: "READY",
					category: { in: ["BROADCAST_IMAGE", "PLATFORM_BROADCAST_IMAGE"] },
				},
			},
		]);
	});

	it("reads nothing for no pictures", async () => {
		await expect(files.sources([])).resolves.toEqual(new Map());
		expect(prisma.operations()).toEqual([]);
	});
});

describe("PrismaBroadcastImageUses", () => {
	it("counts the live broadcasts whose body names a picture, through the factory's scope", async () => {
		const prisma = new RecordingPrisma();
		prisma.answer("$queryRaw", [{ uses: 2 }]);
		const { broadcastImageUses } = new BroadcastImageUseScopeFactory().create(prisma.client);

		await expect(broadcastImageUses.countLiveUses(READY)).resolves.toBe(2);
		expect(broadcastImageUses).toBeInstanceOf(PrismaBroadcastImageUses);
		expect(prisma.sqlOf("$queryRaw").join("")).toContain("jsonb_path_exists(b.body");
		expect(prisma.firstCall("$queryRaw").slice(1)).toEqual([READY]);
	});
});
