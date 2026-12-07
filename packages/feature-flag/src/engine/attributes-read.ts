/**
 * How {@link attributesRead} walks the product's conditions.
 *
 * **Design:** Port (DIP) — naming a condition's attribute and opening a nested one (a condition group) are the
 * product's; ISP — only those two.
 */
export interface ConditionWalk<TCondition, TAttribute extends string> {
	/** The attribute a condition checks. */
	attributeOf(condition: TCondition): TAttribute;
	/** The conditions nested inside one (a group of conditions), or none. */
	nestedConditionsOf(condition: TCondition): readonly TCondition[];
}

/**
 * Every attribute the given rules' conditions read, nested ones included, so only those facts are looked up for a
 * subject (an email domain, a permission list) before deciding.
 *
 * **How to use:** `attributesRead(rules.map((rule) => rule.conditions), { attributeOf, nestedConditionsOf })`.
 * **Where to use:** before evaluating a set of flags and configs, to load only the subject facts their rules need.
 * **Design:** Pure function over a port (DIP); a depth-first walk (SRP). A group that nests itself is walked once,
 * because a condition already seen is not opened again.
 */
export function attributesRead<TCondition, TAttribute extends string>(
	conditionLists: Iterable<readonly TCondition[]>,
	walk: ConditionWalk<TCondition, TAttribute>,
): ReadonlySet<TAttribute> {
	const attributes = new Set<TAttribute>();
	const opened = new Set<TCondition>();
	const visit = (conditions: readonly TCondition[]): void => {
		for (const condition of conditions) {
			attributes.add(walk.attributeOf(condition));
			if (!opened.has(condition)) {
				opened.add(condition);
				visit(walk.nestedConditionsOf(condition));
			}
		}
	};
	for (const conditions of conditionLists) {
		visit(conditions);
	}
	return attributes;
}
