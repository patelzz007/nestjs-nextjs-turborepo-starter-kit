// Who holds one permission: SuperAdmins first, a direct deny beats every other allow, inactive accounts dropped —
// `@kit/authorization`'s rule.
export { resolvePermissionHolders, type PermissionHolderGrants } from "@kit/authorization";
