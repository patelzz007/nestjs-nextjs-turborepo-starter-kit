/** Derive one or two uppercase initials from a display name. */
export function getUserInitials(name: string): string {
	const parts = name
		.trim()
		.split(/\s+/)
		.filter((part) => part.length > 0);
	const [first, ...rest] = parts;
	if (first === undefined) {
		return "?";
	}
	const last = rest.at(-1);
	if (last === undefined) {
		return first.slice(0, 2).toUpperCase();
	}
	return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}
