import { isMerchantEnrollmentAllowedPath } from "@/contexts/identity/lib/enrollment";
import type { CompiledSidebarMenuData, CompiledSidebarMenuItem } from "@workspace/client/lib/sidebar/sidebar-menu-schema";

/** One item of a locked menu: open only when enrollment allows its page, its children locked the same way. */
function lockMenuItem(item: CompiledSidebarMenuItem): CompiledSidebarMenuItem {
	return {
		...item,
		disabled: !isMerchantEnrollmentAllowedPath(item.url),
		children: item.children?.map(lockMenuItem),
	};
}

/** Disable sidebar navigation while email verification is still pending. */
export function applyEnrollmentNavLock(menu: CompiledSidebarMenuData, isLocked: boolean): CompiledSidebarMenuData {
	if (!isLocked) {
		return menu;
	}

	return {
		...menu,
		sections: menu.sections.map((section) => ({
			...section,
			items: section.items.map(lockMenuItem),
		})),
		bottomItems: menu.bottomItems.map(lockMenuItem),
	};
}
