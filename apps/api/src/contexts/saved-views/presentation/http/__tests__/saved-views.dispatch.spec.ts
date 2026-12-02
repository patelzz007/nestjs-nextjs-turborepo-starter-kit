import { describeRoutes } from "../../../../../../e2e/support/controller-harness";
import { SavedViewsController } from "../saved-views.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the service's concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const VIEW = { listKey: "admin.users", name: "Unverified", state: {} };

describeRoutes(SavedViewsController, "controller", [
	{ handler: "list", args: [ACTOR, { listKey: "admin.users" }], calls: "list", with: [ACTOR, "admin.users"] },
	{ handler: "create", args: [ACTOR, VIEW], calls: "save", with: [ACTOR, VIEW] },
	{ handler: "remove", args: [ACTOR, { viewId: "view-1" }], calls: "remove", with: [ACTOR, "view-1"] },
]);
