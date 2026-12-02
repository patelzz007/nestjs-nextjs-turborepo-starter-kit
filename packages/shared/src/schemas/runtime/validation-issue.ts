import type { z } from "zod";

/**
 * The message a form shows for a failed `safeParse`: its first issue's, or `fallback` for an error without
 * issues (a failed parse always has one; the fallback keeps the form's wording should that ever change).
 */
export function firstIssueMessage(error: z.ZodError, fallback: string): string {
	const [issue] = error.issues;
	return issue?.message ?? fallback;
}

/**
 * {@link firstIssueMessage}, led by the field the issue is about (`burst: Too small`), for a form that shows one
 * message for all its fields. An issue about the whole value has no field to name.
 */
export function firstIssueMessageWithField(error: z.ZodError, fallback: string): string {
	const [issue] = error.issues;
	if (issue === undefined) {
		return fallback;
	}
	// `String` also names a symbol key, which `join` alone would throw on.
	const field: string = issue.path.map(String).join(".");
	return field.length === 0 ? issue.message : `${field}: ${issue.message}`;
}
