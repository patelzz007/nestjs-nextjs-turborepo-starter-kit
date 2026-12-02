import type { Prisma } from "@prisma/client";
import { epochMs, type NotificationAttachment } from "@workspace/shared";
import { beforeEach, describe, expect, it } from "vitest";

import { RecordingPrisma } from "../../../../../../e2e/support/recording-prisma";
import { FixedClock } from "../../../../../platform/application/__tests__/fixed-clock";
import { TransactionalEventCollector } from "../../../../../platform/application/events/transactional-event-collector";
import { NotifyRequestError, type NotifyRequest } from "../../../application/ports/notify.port";
import { defineNotificationType } from "../../../domain/catalog/notification-type";
import { BROADCAST_MESSAGE_NOTIFICATION, SHOWCASE_NOTIFICATION, type ShowcasePayload } from "../../../domain/catalog/types/platform.types";
import { destinationHash } from "../../../domain/policies/mask-destination";
import { PHONE_CODE_NOTIFICATION } from "../../../domain/catalog/types/security.types";
import { TransactionalNotify, type NotifyDatabase } from "../transactional-notify.adapter";

const USER_ID = "0b6a3c55-2f1d-4e8a-a7b9-5c4d3e2f1a10";
const ATTACHMENT: NotificationAttachment = {
	name: "cake.webp",
	mimeType: "image/webp",
	sizeBytes: 1_048_576,
	width: 3840,
	height: 2160,
	path: "/api/v1/files/cake/local-public",
	previewPath: "/api/v1/files/cake-1280/local-public",
};

/** The one call notify() makes, kept so a test can read what was written. */
function recordingDatabase(): { readonly db: NotifyDatabase; readonly rows: Prisma.NotificationCreateManyInput[] } {
	const rows: Prisma.NotificationCreateManyInput[] = [];
	const notification = {
		createMany: ({ data }: Prisma.NotificationCreateManyArgs): Promise<{ readonly count: number }> => {
			rows.push(...[data].flat());
			return Promise.resolve({ count: rows.length });
		},
	};
	return { db: { notification }, rows };
}

function notifier(db: NotifyDatabase): TransactionalNotify {
	return new TransactionalNotify(db, new TransactionalEventCollector(), new FixedClock(epochMs(1_800_000_000_000)));
}

const SHOWCASE: NotifyRequest<ShowcasePayload> = {
	type: SHOWCASE_NOTIFICATION,
	recipient: { kind: "user", userId: USER_ID },
	payload: { title: "Fresh from the kitchen", body: "A first look." },
	dedupeKey: "demo:1",
	tenantId: null,
};

describe("TransactionalNotify attachments", () => {
	it("keeps the attachment on the notification row", async () => {
		const { db, rows } = recordingDatabase();
		await notifier(db).notify({ ...SHOWCASE, attachment: ATTACHMENT });
		expect(rows.at(0)?.attachment).toStrictEqual(ATTACHMENT);
	});

	it("writes no attachment when there is none: it is optional", async () => {
		const { db, rows } = recordingDatabase();
		await notifier(db).notify(SHOWCASE);
		expect(rows.at(0)).not.toHaveProperty("attachment");
	});

	it("refuses one on a sensitive type, whose content must not be kept", async () => {
		const { db, rows } = recordingDatabase();
		const refused = notifier(db).notify({
			type: PHONE_CODE_NOTIFICATION,
			recipient: { kind: "contact-point", channel: "SMS", address: "+60123456789" },
			payload: PHONE_CODE_NOTIFICATION.declaration.samplePayload,
			dedupeKey: "code:1",
			tenantId: null,
			attachment: ATTACHMENT,
		});
		await expect(refused).rejects.toBeInstanceOf(NotifyRequestError);
		expect(rows).toHaveLength(0);
	});
});

/** A contact-point type that may go to an email address, to exercise that path (no catalog type does today). */
const CONTACT_EMAIL_NOTIFICATION = defineNotificationType({
	...SHOWCASE_NOTIFICATION.declaration,
	key: "notifications.contact-email-test",
	channels: ["EMAIL"],
	allowsContactRecipient: true,
});

describe("TransactionalNotify requests", () => {
	const prisma = new RecordingPrisma();
	const events = new TransactionalEventCollector();
	const notify = new TransactionalNotify(prisma.client, events, new FixedClock(epochMs(1_800_000_000_000)));

	beforeEach(() => {
		prisma.reset();
		prisma.answer("notification.createMany", { count: 1 });
	});

	it("writes a user's notification once and raises its event", async () => {
		const result = await notify.notify(SHOWCASE);

		expect(result).toMatchObject({ duplicate: false });
		expect(prisma.argsOf("notification.createMany")).toMatchObject([
			{
				data: [
					{
						recipientUserId: USER_ID,
						recipientKey: USER_ID,
						contactAddress: null,
						typeKey: "notifications.showcase",
						category: "ACCOUNT",
						broadcastId: null,
						notBefore: null,
					},
				],
				skipDuplicates: true,
			},
		]);
	});

	it("answers a repeated request as a duplicate", async () => {
		prisma.answer("notification.createMany", { count: 0 });

		await expect(notify.notify(SHOWCASE)).resolves.toEqual({ duplicate: true });
	});

	it("takes a broadcast's category, id and send time", async () => {
		await notify.notify({
			type: BROADCAST_MESSAGE_NOTIFICATION,
			recipient: { kind: "user", userId: USER_ID },
			payload: BROADCAST_MESSAGE_NOTIFICATION.declaration.samplePayload,
			dedupeKey: "broadcast:1",
			tenantId: null,
			category: "PRODUCT",
			broadcastId: "b-1",
			notBefore: 1_800_000_000_001,
		});

		expect(prisma.argsOf("notification.createMany")).toMatchObject([{ data: [{ category: "PRODUCT", broadcastId: "b-1", notBefore: BigInt(1_800_000_000_001) }] }]);
	});

	it("refuses an invalid payload and a category the type does not take", async () => {
		await expect(notify.notify({ ...SHOWCASE, payload: { title: "", body: "x" } })).rejects.toThrow('"notifications.showcase" payload is invalid');
		await expect(notify.notify({ ...SHOWCASE, category: "MARKETING" })).rejects.toThrow("does not take a category from its producer");
		expect(prisma.operations()).toEqual([]);
	});

	it("sends a code to a phone number and lowercases a contact email", async () => {
		await notify.notify({
			type: PHONE_CODE_NOTIFICATION,
			recipient: { kind: "contact-point", channel: "SMS", address: " +60123456789 " },
			payload: { code: "123456" },
			dedupeKey: "code:2",
			tenantId: null,
		});
		await notify.notify({ ...SHOWCASE, type: CONTACT_EMAIL_NOTIFICATION, recipient: { kind: "contact-point", channel: "EMAIL", address: "Ann@Example.com" } });

		expect(prisma.argsOf("notification.createMany")).toMatchObject([
			{ data: [{ recipientUserId: null, recipientKey: destinationHash("+60123456789"), contactAddress: "+60123456789" }] },
			{ data: [{ recipientUserId: null, recipientKey: destinationHash("Ann@Example.com"), contactAddress: "ann@example.com" }] },
		]);
	});

	it("refuses a contact point the type cannot reach", async () => {
		const code = { type: PHONE_CODE_NOTIFICATION, payload: { code: "123456" }, dedupeKey: "code:3", tenantId: null };

		await expect(notify.notify({ ...SHOWCASE, recipient: { kind: "contact-point", channel: "EMAIL", address: "ann@example.com" } })).rejects.toThrow(
			'"notifications.showcase" may only go to a user',
		);
		await expect(notify.notify({ ...code, recipient: { kind: "contact-point", channel: "SMS", address: "12345" } })).rejects.toThrow("cannot go to that phone number");
		await expect(notify.notify({ ...code, recipient: { kind: "contact-point", channel: "EMAIL", address: "ann@example.com" } })).rejects.toThrow(
			"cannot go to that email address",
		);
		await expect(
			notify.notify({ ...SHOWCASE, type: CONTACT_EMAIL_NOTIFICATION, recipient: { kind: "contact-point", channel: "EMAIL", address: "not-an-email" } }),
		).rejects.toThrow("cannot go to that email address");
	});
});
