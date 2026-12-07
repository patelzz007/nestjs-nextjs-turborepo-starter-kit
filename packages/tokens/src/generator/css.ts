// ============================================
// generator/css.ts — a minimal CSS tree and its printer
// ============================================
// The generator builds rules and declarations as data and prints them here, in
// one fixed layout (tab indent, one declaration per line, a blank line between
// top-level rules, a trailing newline), so output never depends on how a
// renderer happened to concatenate strings.

/** `--<name>: <value>;` */
export interface CssDeclaration {
	readonly kind: "declaration";
	/** The custom-property name without the leading `--`. */
	readonly name: string;
	readonly value: string;
}

/** `<selector> { … }` — a style rule or an at-rule block (`@theme inline`, `@layer theme`, `@variant dark`). */
export interface CssRule {
	readonly kind: "rule";
	readonly selector: string;
	readonly children: readonly CssNode[];
}

export type CssNode = CssDeclaration | CssRule;

/** `<text>;` — a top-level at-rule without a block (`@custom-variant nord (…)`). */
export interface CssStatement {
	readonly kind: "statement";
	readonly text: string;
}

const INDENT = "\t";

/**
 * Thrown when one block would declare the same custom property twice (the later one would silently win).
 *
 * **How to use:** thrown by `printStylesheet`; fix the token source that produced the duplicate.
 * **Where to use:** the printer only.
 * **Design:** a named error carrying the selector and names (data for the test, not just text).
 */
export class DuplicateCssDeclarationError extends Error {
	/**
	 * @param selector the block with the duplicates
	 * @param duplicateNames the custom properties declared more than once (without `--`)
	 *
	 * **How to use:** see the class.
	 * **Where to use:** see the class.
	 * **Design:** the message lists every duplicate at once.
	 */
	public constructor(
		public readonly selector: string,
		public readonly duplicateNames: readonly string[],
	) {
		super(`"${selector}" declares ${duplicateNames.map((name) => `--${name}`).join(", ")} more than once`);
		this.name = "DuplicateCssDeclarationError";
	}
}

/**
 * A `--<name>: <value>;` node.
 *
 * **How to use:** `declaration("primary", "oklch(0.5 0.1 250)")`.
 * **Where to use:** every renderer.
 * **Design:** a factory for the CSS tree's leaf (data, printed later by `printStylesheet`).
 */
export function declaration(name: string, value: string): CssDeclaration {
	return { kind: "declaration", name, value };
}

/**
 * A `<selector> { … }` node (a style rule or an at-rule block).
 *
 * **How to use:** `rule(":root", [declaration(…)])`, `rule("@theme inline", […])`.
 * **Where to use:** every renderer.
 * **Design:** Composite — a rule holds declarations and nested rules alike.
 */
export function rule(selector: string, children: readonly CssNode[]): CssRule {
	return { kind: "rule", selector, children };
}

/**
 * A top-level `<text>;` node (an at-rule without a block).
 *
 * **How to use:** `statement("@custom-variant nord (&:where(.nord, .nord *))")`.
 * **Where to use:** the web renderer.
 * **Design:** a factory, like {@link declaration}.
 */
export function statement(text: string): CssStatement {
	return { kind: "statement", text };
}

/**
 * The custom-property names declared directly in a rule (not in nested rules).
 *
 * **How to use:** `declaredNames(rootRule)`.
 * **Where to use:** the printer's duplicate check and the theme-parity check.
 * **Design:** pure query over the tree.
 */
export function declaredNames(target: CssRule): readonly string[] {
	return target.children.flatMap((child) => (child.kind === "declaration" ? [child.name] : []));
}

/**
 * Throws {@link DuplicateCssDeclarationError} when `target` declares a name twice.
 *
 * **Design:** fail loudly at generation time rather than ship CSS where the later value silently wins.
 */
function assertUniqueDeclarations(target: CssRule): void {
	const seen = new Set<string>();
	const duplicates = new Set<string>();
	for (const name of declaredNames(target)) {
		if (seen.has(name)) {
			duplicates.add(name);
		}
		seen.add(name);
	}
	if (duplicates.size > 0) {
		throw new DuplicateCssDeclarationError(target.selector, [...duplicates]);
	}
}

/**
 * The lines of one node at `depth`, nested rules recursively (each rule checked for duplicates).
 *
 * **Design:** recursive printer over the Composite tree; one fixed layout (tab indent).
 */
function printNode(node: CssNode, depth: number): readonly string[] {
	const indent = INDENT.repeat(depth);
	if (node.kind === "declaration") {
		return [`${indent}--${node.name}: ${node.value};`];
	}
	assertUniqueDeclarations(node);
	return [`${indent}${node.selector} {`, ...node.children.flatMap((child) => printNode(child, depth + 1)), `${indent}}`];
}

/**
 * A `/* … *\/` block comment, one ` * ` line per entry (an empty entry is a bare ` *`).
 *
 * **How to use:** `printComment(generatedNotice([…]))`.
 * **Where to use:** {@link printStylesheet}, and outputs that are not stylesheets but need the same header.
 * **Design:** pure formatter (SRP).
 */
export function printComment(lines: readonly string[]): string {
	return ["/*", ...lines.map((line) => (line === "" ? " *" : ` * ${line}`)), " */"].join("\n");
}

/**
 * The whole stylesheet: the header comment, then each top-level rule or statement separated by a blank line, ending
 * in a newline. Throws {@link DuplicateCssDeclarationError} for a block declaring a name twice.
 *
 * **How to use:** `printStylesheet(generatedNotice(["…"]), [rule(":root", …), statement("…")])`.
 * **Where to use:** every renderer, as its last step.
 * **Design:** the one printer (SRP): output never depends on how a renderer concatenated strings.
 */
export function printStylesheet(header: readonly string[], rules: readonly (CssRule | CssStatement)[]): string {
	const blocks = [printComment(header), ...rules.map((topLevel) => (topLevel.kind === "statement" ? `${topLevel.text};` : printNode(topLevel, 0).join("\n")))];
	return `${blocks.join("\n\n")}\n`;
}
