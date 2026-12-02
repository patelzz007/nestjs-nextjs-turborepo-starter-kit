import { describe, expect, it } from "vitest";

import { compileMenu } from "../sidebar-menu-compile";
import { CompiledSidebarMenuItemSchema, SidebarMenuDataSchema } from "../sidebar-menu-schema";

describe("compileMenu", () => {
	it("gives every item an id unique across the whole menu, from its section and title, nesting children under their parent", () => {
		const data = SidebarMenuDataSchema.parse({
			header: { title: "Admin", subtitle: "Console" },
			sections: [
				{
					title: "Main Menu",
					labelKey: "sections.main",
					color: "blue",
					items: [
						{ title: "Users", labelKey: "users", url: "/users", children: [{ title: "All Users", labelKey: "users.all", url: "/users" }] },
						{ title: "Users", labelKey: "users", url: "/users-again" },
					],
				},
			],
			bottomItems: [{ title: "Settings", labelKey: "settings", url: "/settings" }],
		});

		const compiled = compileMenu(data);

		const [section] = compiled.sections;
		expect(section?.key).toBe("Main Menu");
		expect(section?.items.map((item) => item.id)).toStrictEqual(["main-menu-users", "main-menu-users-2"]);
		expect(section?.items.at(0)?.children?.map((item) => item.id)).toStrictEqual(["main-menu-users-all-users"]);
		expect(section?.items.at(1)?.children).toBeUndefined();
		expect(compiled.bottomItems.map((item) => item.id)).toStrictEqual(["settings"]);
		expect(compiled.header).toStrictEqual({ title: "Admin", subtitle: "Console" });
	});
});

describe("CompiledSidebarMenuItemSchema", () => {
	it("validates a compiled item and its children, all the way down", () => {
		const leaf = { id: "users.all", title: "All users", labelKey: "users.all", url: "/users" };
		expect(CompiledSidebarMenuItemSchema.safeParse({ ...leaf, id: "users", labelKey: "users", children: [leaf] }).success).toBe(true);
		expect(CompiledSidebarMenuItemSchema.safeParse({ ...leaf, children: [{ ...leaf, labelKey: "Not A Key" }] }).success).toBe(false);
	});
});
