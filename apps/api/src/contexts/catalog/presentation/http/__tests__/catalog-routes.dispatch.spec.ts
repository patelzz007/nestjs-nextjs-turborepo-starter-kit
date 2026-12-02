import { describeRoutes, type DispatchCase } from "../../../../../../e2e/support/controller-harness";
import { ProductController } from "../product.controller";
import { SampleCategoryController } from "../sample-category.controller";

/** What the parameter decorators hand the routes (the routes pass them on, so their shape is the service's concern). */
const ACTOR = { kind: "user", userId: "user-1" };
const QUERY = { page: 1 };
const ITEM = { name: "Oat milk" };
const ID = { id: "0199d0c0-0000-7000-8000-0000000000e1" };

/** A route both catalogue controllers have. */
type CrudRoute = Extract<keyof ProductController & keyof SampleCategoryController, string>;

/** One route case that fits either controller. */
type CrudCase = Omit<DispatchCase<ProductController>, "handler"> & { readonly handler: CrudRoute };

/** The same CRUD routes over the same service shape: both catalogue controllers expose exactly these. */
const CRUD: readonly CrudCase[] = [
	{ handler: "list", args: [ACTOR, QUERY], calls: "list", with: [ACTOR, QUERY] },
	{ handler: "bulkCreate", args: [ACTOR, { items: [ITEM] }], calls: "createMany", with: [ACTOR, [ITEM]] },
	{ handler: "bulkDelete", args: [ACTOR, { ids: [ID.id] }], calls: "deleteMany", with: [ACTOR, [ID.id]] },
	{ handler: "get", args: [ACTOR, ID], calls: "getById", with: [ACTOR, ID.id] },
	{ handler: "create", args: [ACTOR, ITEM], calls: "create", with: [ACTOR, ITEM] },
	{ handler: "update", args: [ACTOR, ID, ITEM], calls: "update", with: [ACTOR, ID.id, ITEM] },
	{ handler: "delete", args: [ACTOR, ID], calls: "delete", with: [ACTOR, ID.id], replies: { success: true } },
	{ handler: "restore", args: [ACTOR, ID], calls: "restore", with: [ACTOR, ID.id] },
];

describeRoutes(ProductController, "controller", CRUD);
describeRoutes(SampleCategoryController, "controller", CRUD);
