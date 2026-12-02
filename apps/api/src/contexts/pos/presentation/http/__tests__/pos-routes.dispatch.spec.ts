import { describeRoutes, sent, type MessageClass } from "../../../../../../e2e/support/controller-harness";
import { ChangePosSettingsCommand } from "../../../application/commands/change-pos-settings/change-pos-settings.command";
import { CheckoutSaleCommand } from "../../../application/commands/checkout-sale/checkout-sale.command";
import { IssueApiKeyCommand } from "../../../application/commands/issue-api-key/issue-api-key.command";
import { IssuePairingCodeCommand } from "../../../application/commands/issue-pairing-code/issue-pairing-code.command";
import { PairTerminalCommand } from "../../../application/commands/pair-terminal/pair-terminal.command";
import { RegisterTerminalCommand } from "../../../application/commands/register-terminal/register-terminal.command";
import { RemoveTerminalCommand } from "../../../application/commands/remove-terminal/remove-terminal.command";
import { RevokeApiKeyCommand } from "../../../application/commands/revoke-api-key/revoke-api-key.command";
import { ValidateRedemptionCodesCommand } from "../../../application/commands/validate-redemption-codes/validate-redemption-codes.command";
import { GetPosSettingsQuery } from "../../../application/queries/get-pos-settings/get-pos-settings.query";
import { GetTerminalQuery } from "../../../application/queries/get-terminal/get-terminal.query";
import { GetTerminalSummaryQuery } from "../../../application/queries/get-terminal-summary/get-terminal-summary.query";
import { ListApiKeysQuery } from "../../../application/queries/list-api-keys/list-api-keys.query";
import { ListTenantRedemptionsQuery } from "../../../application/queries/list-tenant-redemptions/list-tenant-redemptions.query";
import { ListTerminalsQuery } from "../../../application/queries/list-terminals/list-terminals.query";
import { IntegrationRedemptionsController } from "../integration-redemptions.controller";
import { RedemptionsController } from "../redemptions.controller";
import { TenantApiKeysController } from "../tenant-api-keys.controller";
import { TenantRedemptionsController } from "../tenant-redemptions.controller";
import { PosTerminalsController, TenantTerminalsController } from "../tenant-terminals.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the handlers' concern). */
const ACTOR = { kind: "api_key", apiKeyId: "key-1" };
const MERCHANT = { tenantId: "org-1" };
const SLUG = { tenantSlug: "brew-and-bean" };
const QUERY = { page: 1 };
const TILL = { apiKeyId: "key-1", tenantId: "org-1", locationId: "location-1", terminalId: "KL-REGISTER-01" };
const SALE = { billTotalMinor: 1_250, codes: ["ABCD-1234"] };
const TERMINAL = { ...SLUG, id: "terminal-1" };

/** `execute` on the command or query bus with `type` built from the route's actor and `input`. */
function executes(type: MessageClass, input: object): readonly object[] {
	return [sent(type, { actor: ACTOR, input })];
}

describeRoutes(IntegrationRedemptionsController, "controller", [
	{ handler: "listRedemptions", args: [ACTOR, MERCHANT, QUERY], calls: "execute", with: executes(ListTenantRedemptionsQuery, { ...QUERY, ...MERCHANT }) },
]);

describeRoutes(TenantRedemptionsController, "controller", [
	{ handler: "listRedemptions", args: [ACTOR, MERCHANT, SLUG, QUERY], calls: "execute", with: executes(ListTenantRedemptionsQuery, { ...QUERY, ...MERCHANT }) },
]);

describeRoutes(RedemptionsController, "controller", [
	{ handler: "validate", args: [ACTOR, TILL, SALE], calls: "execute", with: [sent(ValidateRedemptionCodesCommand, { actor: ACTOR, point: TILL, input: SALE })] },
	{ handler: "checkout", args: [ACTOR, TILL, SALE], calls: "execute", with: [sent(CheckoutSaleCommand, { actor: ACTOR, point: TILL, input: SALE })] },
]);

describeRoutes(TenantApiKeysController, "controller", [
	{ handler: "listKeys", args: [ACTOR, MERCHANT, SLUG, QUERY], calls: "execute", with: executes(ListApiKeysQuery, { ...QUERY, ...MERCHANT }) },
	{ handler: "createKey", args: [ACTOR, MERCHANT, SLUG, { name: "Front till" }], calls: "execute", with: executes(IssueApiKeyCommand, { name: "Front till", ...MERCHANT }) },
	{ handler: "revokeKey", args: [ACTOR, MERCHANT, { ...SLUG, keyId: "key-2" }], calls: "execute", with: executes(RevokeApiKeyCommand, { ...MERCHANT, keyId: "key-2" }) },
]);

describeRoutes(TenantTerminalsController, "controller", [
	{ handler: "list", args: [ACTOR, MERCHANT, SLUG, QUERY], calls: "execute", with: executes(ListTerminalsQuery, { ...QUERY, ...MERCHANT }) },
	{ handler: "create", args: [ACTOR, MERCHANT, SLUG, { name: "Till 2" }], calls: "execute", with: executes(RegisterTerminalCommand, { name: "Till 2", ...MERCHANT }) },
	{
		handler: "summary",
		args: [ACTOR, MERCHANT, SLUG, { locationId: "location-1" }],
		calls: "execute",
		with: executes(GetTerminalSummaryQuery, { locationId: "location-1", ...MERCHANT }),
	},
	{ handler: "getSettings", args: [ACTOR, MERCHANT, SLUG], calls: "execute", with: executes(GetPosSettingsQuery, MERCHANT) },
	{
		handler: "updateSettings",
		args: [ACTOR, MERCHANT, SLUG, { offlineMinutes: 5 }],
		calls: "execute",
		with: executes(ChangePosSettingsCommand, { offlineMinutes: 5, ...MERCHANT }),
	},
	{ handler: "get", args: [ACTOR, MERCHANT, TERMINAL], calls: "execute", with: executes(GetTerminalQuery, { ...MERCHANT, terminalRowId: "terminal-1" }) },
	{ handler: "issuePairingCode", args: [ACTOR, MERCHANT, TERMINAL], calls: "execute", with: executes(IssuePairingCodeCommand, { ...MERCHANT, terminalRowId: "terminal-1" }) },
	{ handler: "remove", args: [ACTOR, MERCHANT, TERMINAL], calls: "execute", with: executes(RemoveTerminalCommand, { ...MERCHANT, terminalRowId: "terminal-1" }) },
]);

describeRoutes(PosTerminalsController, "controller", [
	{ handler: "pair", args: [ACTOR, { code: "482913" }], calls: "execute", with: executes(PairTerminalCommand, { code: "482913" }) },
]);
