import { epochMs } from "@workspace/shared";
import { describe, expect, it } from "vitest";

import { MerchantInviteExpiredError, OnboardingDocumentsClosedError, TeamInviteExpiredError } from "../../errors/tenants.errors";
import {
	assertDocumentsWindowOpen,
	assertOnboardingInviteNotExpired,
	assertTeamInviteNotExpired,
	documentsWindowOpen,
	documentsWindowStart,
	ONBOARDING_DOCUMENTS_WINDOW_MS,
	type DocumentsWindowFacts,
} from "../invitation-validity.policy";

const NOW = epochMs(1_790_000_000_000);
const OPEN: DocumentsWindowFacts = { kind: "PLATFORM_ONBOARDING", status: "ACCEPTED", acceptedByUserId: "user-1", acceptedAt: NOW, documentsSubmittedAt: null };

describe("invitation validity", () => {
	it("keeps a team invite usable up to and including its expiry, and refuses it after", () => {
		expect((): void => {
			assertTeamInviteNotExpired(NOW, NOW);
		}).not.toThrow();
		expect((): void => {
			assertTeamInviteNotExpired(epochMs(NOW - 1), NOW);
		}).toThrow(TeamInviteExpiredError);
	});

	it("closes an onboarding invite at its expiry", () => {
		expect((): void => {
			assertOnboardingInviteNotExpired(epochMs(NOW + 1), NOW);
		}).not.toThrow();
		expect((): void => {
			assertOnboardingInviteNotExpired(NOW, NOW);
		}).toThrow(MerchantInviteExpiredError);
	});

	it("starts the document window one window before now, never before the epoch", () => {
		expect(documentsWindowStart(NOW)).toBe(NOW - ONBOARDING_DOCUMENTS_WINDOW_MS);
		expect(documentsWindowStart(epochMs(10))).toBe(0);
	});

	it("opens the document window only for an accepted onboarding invite, inside the window, before one submission", () => {
		expect(documentsWindowOpen(OPEN, NOW)).toBe(true);
		expect(documentsWindowOpen({ ...OPEN, kind: "TEAM_MEMBER" }, NOW)).toBe(false);
		expect(documentsWindowOpen({ ...OPEN, status: "PENDING" }, NOW)).toBe(false);
		expect(documentsWindowOpen({ ...OPEN, acceptedByUserId: null }, NOW)).toBe(false);
		expect(documentsWindowOpen({ ...OPEN, acceptedAt: null }, NOW)).toBe(false);
		expect(documentsWindowOpen({ ...OPEN, acceptedAt: epochMs(NOW - ONBOARDING_DOCUMENTS_WINDOW_MS - 1) }, NOW)).toBe(false);
		expect(documentsWindowOpen({ ...OPEN, documentsSubmittedAt: NOW }, NOW)).toBe(false);
	});

	it("refuses documents once the window is closed", () => {
		expect((): void => {
			assertDocumentsWindowOpen(OPEN, NOW);
		}).not.toThrow();
		expect((): void => {
			assertDocumentsWindowOpen({ ...OPEN, documentsSubmittedAt: NOW }, NOW);
		}).toThrow(OnboardingDocumentsClosedError);
	});
});
