// Reads a UI kit's API reference from its real TypeScript, for every showcase
// generator (the web's apps/admin scripts/showcase-api.ts and the mobile's
// packages/tooling mobile-showcase): the components, hooks and helpers a kit
// module exports, and for each component the props it declares itself (name,
// type, default, description), with what it inherits summarised in one line.
//
// Types and descriptions come from the type checker (TypeScript 7's
// `typescript/unstable/sync` API) and the JSDoc on each declaration; a default
// is the initializer of the destructured prop, a `props.x ?? value` fallback,
// or the `cva` default variant. A component split by concern (plan F-09/F-10)
// keeps those in the files it imports, so the reader looks there too: outward
// along relative imports from the component's file and the module it is
// documented from, the nearest file that names a default winning.
//
// **Design:**
// - Single Responsibility: this module turns a kit file into `ApiEntry` rows. It
//   does not decide which modules a component documents, nor how the rows are
//   written out; each app owns that.
// - Dependency Inversion / Strategy: where an inherited prop comes from is a
//   platform rule (Base UI and HTML on the web, React Native on mobile), so the
//   app passes an `InheritancePolicy` and this module never names a platform.
// - Encapsulation: `KitApiReader` holds the checker session privately; callers
//   only reach it inside `KitApiReader.open`, which always closes the server.

import path from "node:path";

import type { Node, SourceFile } from "typescript/unstable/ast";
import { isBindingElement, isCallExpression, isIdentifier, isObjectBindingPattern, isVariableDeclaration } from "typescript/unstable/ast/is";
import { API, SignatureKind, SymbolFlags, type Checker, type Project, type Symbol as TsSymbol, type Type } from "typescript/unstable/sync";

/** A type longer than this is cut, with an ellipsis: the full type is one click away in the source. */
const MAX_TYPE_LENGTH = 240;
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*$/u;
const HOOK_NAME = /^use[A-Z][A-Za-z0-9]*$/u;
const FUNCTION_NAME = /^[a-z][A-Za-z0-9]*$/u;
/** `cva()` style constants: documented through the component that uses them. */
const VARIANTS_SUFFIX = "Variants";
/** React contexts: plumbing between a component's parts, read through its hooks. */
const CONTEXT_SUFFIX = "Context";
const DEFAULT_VARIANTS = /defaultVariants:\s*\{(?<body>[^}]*)\}/u;
/** A constant's initializer worth showing in place of its name. */
const LITERAL_DEFAULT = /^(?:"[^"]*"|-?\d[\d_.]*|true|false|null)$/u;
const DEFAULT_VARIANT_ENTRY = /(?<key>[A-Za-z0-9_]+):\s*(?<value>"[^"]*"|true|false|\d+)/gu;
/**
 * A prop's fallback where a component reads its props object: `props.size ?? "md"`, `props.views ?? DEFAULT_VIEWS`,
 * `props.hour ?? CONFIG.hour`. The value is a literal or a (dotted) constant, never a call or an expression.
 */
const PROPS_FALLBACK = /\bprops\.(?<key>[A-Za-z0-9_]+)\s*\?\?\s*(?<value>"[^"]*"|-?\d[\d_.]*|[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)(?=\s*[,;)\]}])/gu;
/** A string literal default (`"md"`). */
const STRING_LITERAL = /^"[^"]*"$/u;
/** A named type in a type's text: an alias or interface, whose members the text does not spell out. */
const NAMED_TYPE = /^[A-Z]/u;
/** A numeric literal default (`30`, `-2`, `1_000`). */
const NUMBER_LITERAL = /^-?\d[\d_.]*$/u;
/** A module-level constant whose value is a plain literal: `const DEFAULT_SLOT_DURATION_MINUTES = 30;`. */
const LITERAL_CONSTANT = /\bconst (?<name>[A-Z][A-Z0-9_]*)(?::[^=;]+)?\s*=\s*(?<value>"[^"]*"|-?\d[\d_.]*|true|false|null);/gu;
/** A relative import or re-export: how a component split by concern reaches the files that hold its defaults. */
const RELATIVE_IMPORT = /from "(?<specifier>\.{1,2}\/[^"]+)"/gu;
/** How a relative specifier names a source file: as written, or without its extension, or as a folder's index. */
const SPECIFIER_SUFFIXES: readonly string[] = ["", ".tsx", ".ts", "/index.tsx", "/index.ts"];
const NODE_MODULES = "/node_modules/";
const VARIANT_PACKAGE = "/class-variance-authority/";
/** The error prefix every failure of this module carries. */
const ERROR_PREFIX = "showcase generator —";

export type ApiEntryKind = "component" | "hook" | "function";

/** One prop a component declares itself. */
export interface ApiProp {
	readonly name: string;
	readonly type: string;
	/** The default as source text (`"md"`, `false`), or `null` when there is none. */
	readonly defaultValue: string | null;
	readonly description: string;
	readonly required: boolean;
}

/** One export: a component with its props, or a hook / helper with its signature. */
export interface ApiEntry {
	readonly name: string;
	readonly kind: ApiEntryKind;
	/** The specifier to import it from, e.g. `@workspace/ui/components/code-block`. */
	readonly module: string;
	readonly description: string;
	/** A component's own props (empty for hooks and helpers). */
	readonly props: readonly ApiProp[];
	/** What else a component accepts, e.g. `Base UI Button props`, `React Native props`. */
	readonly inherits: readonly string[];
	/** A hook's or helper's call signature; `null` for components. */
	readonly signature: string | null;
}

/** One showcase component's API reference: its slug and its entries in reading order. */
export interface ComponentApi {
	readonly slug: string;
	readonly entries: readonly ApiEntry[];
}

/**
 * Where an inherited prop comes from, by the path of the file that declares it.
 *
 * **Design:** the Strategy the reader depends on (Dependency Inversion): one
 * implementation per platform, written in the app's generator.
 *
 * **How to use:** return a one-line name (`"React Native props"`) to list it
 * under "inherits", or `null` to leave the prop out silently.
 *
 * **Where to use:** passed to `KitApiReader.open`.
 */
export type InheritancePolicy = (declarationPath: string) => string | null;

/**
 * The `defaultVariants` of every `cva(...)` call in `source` — a key two calls disagree on is left out.
 *
 * **Design:** a pure function over source text (no checker needed).
 *
 * **How to use:** `cvaDefaultsOf(fileText).get("size")` returns `"\"md\""`.
 *
 * **Where to use:** a component's prop defaults, beside its destructured ones.
 */
export function cvaDefaultsOf(source: string): ReadonlyMap<string, string> {
	return agreedDefaults(cvaDefaultPairs(source));
}

/**
 * The `props.x ?? value` fallbacks in `source`, by prop name — a prop two fallbacks disagree on is left out.
 *
 * **Design:** a pure function over source text, the twin of `cvaDefaultsOf` for a component that reads its props
 * object instead of destructuring it.
 *
 * **How to use:** `propsFallbacksOf("open: props.open ?? false").get("open")` returns `"false"`.
 *
 * **Where to use:** a component's prop defaults, beside its destructured and `cva` ones.
 */
export function propsFallbacksOf(source: string): ReadonlyMap<string, string> {
	return agreedDefaults(propsFallbackPairs(source));
}

/**
 * Whether a default's source text can be a value of the prop's type: a literal must be one the type accepts (`false`
 * a `boolean` or `false`, `"md"` a `string` or `"md"`, `30` a `number` or `30`, `null` a `null`); a constant's name,
 * and any value of a named type (whose members its text does not spell out), is taken as given. It keeps a `cva` variant from labelling a same-named prop of another kind — the `placeholder:
 * false` style variant is not the default of a `placeholder?: string` text.
 *
 * **Design:** a pure function over the type's text (no checker needed), so every generator applies one rule.
 *
 * **How to use:** `defaultFitsType("string", "false")` is `false`; `defaultFitsType('"sm" | "md"', '"md"')` is `true`.
 *
 * **Where to use:** before showing a found default beside its prop.
 */
export function defaultFitsType(typeText: string, value: string): boolean {
	const words = new Set(typeText.split(/[^\w"$.-]+/u));
	// A named type (`ChartSize`, `TimePickerHourCycle`) prints as its name, not its members: it is taken as fitting.
	if ([...words].some((word: string): boolean => NAMED_TYPE.test(word))) {
		return true;
	}
	if (value === "true" || value === "false") {
		return words.has("boolean") || words.has(value);
	}
	if (value === "null") {
		return words.has("null");
	}
	if (STRING_LITERAL.test(value)) {
		return words.has("string") || typeText.includes(value);
	}
	return NUMBER_LITERAL.test(value) ? words.has("number") || words.has(value) : true;
}

/** Every `[key, value]` default variant of every `cva(...)` call in `source`. */
function cvaDefaultPairs(source: string): [string, string][] {
	return source
		.split("cva(")
		.slice(1)
		.flatMap((block: string): [string, string][] =>
			// The entry pattern requires both groups.
			[...(DEFAULT_VARIANTS.exec(block)?.groups?.body ?? "").matchAll(DEFAULT_VARIANT_ENTRY)].map((entry): [string, string] => [
				[entry.groups?.key].join(""),
				[entry.groups?.value].join(""),
			]),
		);
}

/** Every `[prop, value]` fallback of the form `props.prop ?? value` in `source`. */
function propsFallbackPairs(source: string): [string, string][] {
	// The fallback pattern requires both groups.
	return [...source.matchAll(PROPS_FALLBACK)].map((match): [string, string] => [[match.groups?.key].join(""), [match.groups?.value].join("")]);
}

/**
 * Every `[NAME, literal]` of a module-level `const NAME = literal;` in `source` (a type annotation allowed): a default
 * reads `0` rather than `DEFAULT_DAY_START_HOUR`, as the checker-resolved destructured defaults do.
 */
function literalConstantPairs(source: string): [string, string][] {
	// The constant pattern requires both groups.
	return [...source.matchAll(LITERAL_CONSTANT)].map((match): [string, string] => [[match.groups?.name].join(""), [match.groups?.value].join("")]);
}

/** The keys `pairs` give one value only, with that value: two sources that disagree name no default. */
function agreedDefaults(pairs: readonly (readonly [string, string])[]): ReadonlyMap<string, string> {
	const found = new Map<string, Set<string>>();
	for (const [key, value] of pairs) {
		found.set(key, (found.get(key) ?? new Set<string>()).add(value));
	}
	return new Map([...found].filter(([, values]): boolean => values.size === 1).map(([key, values]): [string, string] => [key, [...values].join("")]));
}

/**
 * `text` on one line, cut to `MAX_TYPE_LENGTH` with an ellipsis.
 *
 * **Design:** a pure function, so every generated type reads the same.
 *
 * **How to use:** `clipType(checker.typeToString(type))`.
 *
 * **Where to use:** a prop's type and a hook's signature.
 */
export function clipType(text: string): string {
	const flat = text.replace(/\s+/gu, " ");
	return flat.length <= MAX_TYPE_LENGTH ? flat : `${flat.slice(0, MAX_TYPE_LENGTH - 1)}…`;
}

const KIND_ORDER: Readonly<Record<ApiEntryKind, number>> = { component: 0, hook: 1, function: 2 };

/**
 * Reading order: the component the page is named after, its other components, then hooks, then helpers (module order within each).
 *
 * **Design:** a pure, stable sort.
 *
 * **How to use:** `orderEntries("Button", entries)`.
 *
 * **Where to use:** after collecting a component's entries from all its modules.
 */
export function orderEntries(primary: string, entries: readonly ApiEntry[]): ApiEntry[] {
	const rank = (entry: ApiEntry): number => (entry.name === primary ? -1 : KIND_ORDER[entry.kind]);
	return entries
		.map((entry: ApiEntry, position: number): { entry: ApiEntry; position: number } => ({ entry, position }))
		.sort((left, right): number => rank(left.entry) - rank(right.entry) || left.position - right.position)
		.map(({ entry }): ApiEntry => entry);
}

/**
 * `entries` with each name kept once (its first occurrence): a re-export documented by two modules shows once.
 *
 * **Design:** a pure function.
 *
 * **How to use:** `uniqueByName([...fromModuleA, ...fromModuleB])`.
 *
 * **Where to use:** before `orderEntries`, when a component documents several modules.
 */
export function uniqueByName(entries: readonly ApiEntry[]): ApiEntry[] {
	const seen = new Set<string>();
	return entries.filter((entry: ApiEntry): boolean => {
		if (seen.has(entry.name)) {
			return false;
		}
		seen.add(entry.name);
		return true;
	});
}

/** The JSDoc text as one paragraph. */
function oneParagraph(text: string): string {
	return text.replace(/\s+/gu, " ").trim();
}

/** The first `{ a = 1, b }` parameter pattern under `node`: where a component destructures its props. */
function propsPatternOf(node: Node): Node | undefined {
	return node.forEachChild((child: Node): Node | undefined => (isObjectBindingPattern(child) ? child : propsPatternOf(child)));
}

function kindOf(name: string): ApiEntryKind | null {
	if (name.endsWith(VARIANTS_SUFFIX) || name.endsWith(CONTEXT_SUFFIX)) {
		return null;
	}
	if (HOOK_NAME.test(name)) {
		return "hook";
	}
	if (COMPONENT_NAME.test(name)) {
		return "component";
	}
	return FUNCTION_NAME.test(name) ? "function" : null;
}

/** Whether a declaration is a `const x = cva(...)`, documented through its component instead. */
function isVariantsConstant(declaration: Node | undefined): boolean {
	return (
		declaration !== undefined &&
		isVariableDeclaration(declaration) &&
		declaration.initializer !== undefined &&
		isCallExpression(declaration.initializer) &&
		declaration.initializer.expression.getText(declaration.getSourceFile()) === "cva"
	);
}

/**
 * One open type-checker session over a kit's program, reading `ApiEntry` rows from its files.
 *
 * **Design:** Encapsulation — the checker, the project and the platform policy
 * are private; the only way in is `KitApiReader.open`, which starts the
 * TypeScript server once and always closes it (no leaked process). Strategy —
 * the `InheritancePolicy` is injected, so the class is closed for modification
 * and open to a new platform.
 *
 * **How to use:**
 * ```ts
 * const apis = KitApiReader.open(tsconfigPath, cwd, inheritedFrom, (reader) => reader.entriesOf(file, "@workspace/ui/components/button", label));
 * ```
 *
 * **Where to use:** each app's API generator; one `open` per generator run.
 */
export class KitApiReader {
	private readonly _checker: Checker;
	private readonly _project: Project;
	private readonly _inheritedFrom: InheritancePolicy;

	private constructor(project: Project, inheritedFrom: InheritancePolicy) {
		this._checker = project.checker;
		this._project = project;
		this._inheritedFrom = inheritedFrom;
	}

	/**
	 * Starts the TypeScript server on `tsconfigPath`, runs `read` with a reader over its program, then closes the server.
	 *
	 * **How to use:** `KitApiReader.open(path.join(root, "tsconfig.json"), root, policy, (reader) => …)`.
	 */
	public static open<TResult>(tsconfigPath: string, cwd: string, inheritedFrom: InheritancePolicy, read: (reader: KitApiReader) => TResult): TResult {
		const api = new API({ cwd });
		try {
			const snapshot = api.updateSnapshot({ openProjects: [tsconfigPath] });
			const project = snapshot.getProjects().at(0);
			if (project === undefined) {
				throw new Error(`${ERROR_PREFIX} no TypeScript project for ${path.relative(cwd, tsconfigPath)}`);
			}
			return read(new KitApiReader(project, inheritedFrom));
		} finally {
			api.close();
		}
	}

	/**
	 * The documented exports of one kit file, each imported by `moduleSpecifier`.
	 *
	 * **How to use:** `reader.entriesOf("/abs/kit/button.tsx", "@workspace/ui/components/button", "tsconfig.json")`;
	 * `programLabel` names the program in the error when the file is outside it.
	 */
	public entriesOf(file: string, moduleSpecifier: string, programLabel: string): ApiEntry[] {
		const sourceFile = this._project.program.getSourceFile(file);
		const moduleSymbol = sourceFile === undefined ? undefined : this._checker.getSymbolAtLocation(sourceFile);
		if (sourceFile === undefined || moduleSymbol === undefined) {
			throw new Error(`${ERROR_PREFIX} ${file} is not part of ${programLabel}'s program`);
		}
		return this._checker
			.getExportsOfModule(moduleSymbol)
			.map((exported: TsSymbol): ApiEntry | null => this.entryOf(exported, moduleSpecifier, sourceFile))
			.filter((entry: ApiEntry | null): entry is ApiEntry => entry !== null);
	}

	/** Design: one export → one row or none; `documented` is the module it is read from (for its defaults). */
	private entryOf(exported: TsSymbol, moduleSpecifier: string, documented: SourceFile): ApiEntry | null {
		const kind = kindOf(exported.name);
		const symbol = this.targetOf(exported);
		if (kind === null || symbol.valueDeclaration === undefined || isVariantsConstant(symbol.valueDeclaration.resolve(this._project))) {
			return null;
		}
		// The checker types every exported value; the filter only satisfies its optional result.
		const [entry = null] = [this._checker.getTypeOfSymbol(symbol)]
			.filter((found): found is Type => found !== undefined)
			.map((type: Type): ApiEntry | null =>
				kind === "component"
					? this.componentEntry(exported.name, { moduleSpecifier, documented }, symbol, type)
					: this.callableEntry(exported.name, kind, moduleSpecifier, symbol, type),
			);
		return entry;
	}

	private targetOf(symbol: TsSymbol): TsSymbol {
		return (symbol.flags & SymbolFlags.Alias) === 0 ? symbol : this._checker.getAliasedSymbol(symbol);
	}

	/** A default the reader can use as is: `2000` rather than `DEFAULT_COPY_FEEDBACK_MS`, when the constant is a plain literal. */
	private defaultTextOf(initializer: Node): string {
		const text = initializer.getText(initializer.getSourceFile());
		if (!isIdentifier(initializer)) {
			return text;
		}
		const symbol = this._checker.getSymbolAtLocation(initializer);
		const declaration = symbol === undefined ? undefined : this.targetOf(symbol).valueDeclaration?.resolve(this._project);
		if (declaration !== undefined && isVariableDeclaration(declaration) && declaration.initializer !== undefined) {
			const value = declaration.initializer.getText(declaration.getSourceFile());
			return LITERAL_DEFAULT.test(value) ? value : text;
		}
		return text;
	}

	/** The defaults a component's props pattern gives, by prop name (source text). */
	private patternDefaultsOf(declaration: Node): ReadonlyMap<string, string> {
		const pattern = propsPatternOf(declaration);
		const defaults = new Map<string, string>();
		if (pattern === undefined || !isObjectBindingPattern(pattern)) {
			return defaults;
		}
		const sourceFile = declaration.getSourceFile();
		for (const element of pattern.elements) {
			if (isBindingElement(element) && element.initializer !== undefined) {
				// A destructured prop always has its name (the checker API types it optional).
				defaults.set([(element.propertyName ?? element.name)?.getText(sourceFile)].join(""), this.defaultTextOf(element.initializer));
			}
		}
		return defaults;
	}

	/** One prop row, or `null` when the prop is inherited (and recorded in `inherits`). */
	private propOf(prop: TsSymbol, defaults: ReadonlyMap<string, string>, inherits: Set<string>): ApiProp | null {
		// A prop of a declared type always has its declaration.
		const declarationPath = [prop.declarations.at(0)?.path].join("");
		if (declarationPath.includes(NODE_MODULES) && !declarationPath.includes(VARIANT_PACKAGE)) {
			const from = this._inheritedFrom(declarationPath);
			if (from !== null) {
				inherits.add(from);
			}
			return null;
		}
		// The checker types every property symbol; "unknown" only satisfies its optional result.
		const [typeText = "unknown"] = [this._checker.getTypeOfSymbol(prop)]
			.filter((found): found is Type => found !== undefined)
			.map((found: Type): string => this._checker.typeToString(found));
		const optional = (prop.flags & SymbolFlags.Optional) !== 0;
		const found = defaults.get(prop.name);
		return {
			name: prop.name,
			type: clipType(typeText.replace(/ \| undefined$/u, "")),
			defaultValue: found !== undefined && defaultFitsType(typeText, found) ? found : null,
			description: oneParagraph(this._checker.getDocumentationCommentOfSymbol(prop)),
			required: !optional,
		};
	}

	/** Design: the program's files `source` imports or re-exports by a relative specifier (one per specifier). */
	private relativeImportsOf(source: SourceFile): readonly SourceFile[] {
		return [...source.text.matchAll(RELATIVE_IMPORT)].flatMap((match): SourceFile[] => {
			// The import pattern requires its group.
			const base = path.resolve(path.dirname(source.fileName), [match.groups?.specifier].join(""));
			return SPECIFIER_SUFFIXES.flatMap((suffix: string): SourceFile[] =>
				[this._project.program.getSourceFile(`${base}${suffix}`)].filter((found) => found !== undefined),
			).slice(0, 1);
		});
	}

	/**
	 * The `cva` and `props.x ??` defaults found from `starts` outward along relative imports: each ring of files (the
	 * starting ones, then what they import, …) agrees on its own values, and a nearer ring overrides a farther one. A
	 * value naming a literal constant of a visited file reads as that literal.
	 *
	 * Design: a breadth-first walk over the import graph, so a component's own files outrank a shared helper's.
	 */
	private importedDefaultsOf(starts: readonly SourceFile[]): ReadonlyMap<string, string> {
		const seen = new Map<string, SourceFile>(starts.map((source: SourceFile): [string, SourceFile] => [source.fileName, source]));
		const rings: (readonly SourceFile[])[] = [];
		for (let ring: readonly SourceFile[] = [...seen.values()]; ring.length > 0;) {
			rings.push(ring);
			const next = new Map(
				ring
					.flatMap((source: SourceFile): readonly SourceFile[] => this.relativeImportsOf(source))
					.filter((source: SourceFile): boolean => !seen.has(source.fileName))
					.map((source: SourceFile): [string, SourceFile] => [source.fileName, source]),
			);
			for (const [file, source] of next) {
				seen.set(file, source);
			}
			ring = [...next.values()];
		}
		const constants = agreedDefaults([...seen.values()].flatMap((source: SourceFile): [string, string][] => literalConstantPairs(source.text)));
		return new Map(
			// Farthest ring first, so a nearer ring's value overwrites it in the map (a copy: `toReversed` is ES2023, and
			// the apps compile this file under ES2022).
			[...rings]
				.reverse()
				.flatMap((ring: readonly SourceFile[]): [string, string][] =>
					[...agreedDefaults(ring.flatMap(({ text }: SourceFile): [string, string][] => [...cvaDefaultPairs(text), ...propsFallbackPairs(text)]))].map(
						([key, value]): [string, string] => [key, constants.get(value) ?? value],
					),
				),
		);
	}

	private componentEntry(name: string, origin: { readonly moduleSpecifier: string; readonly documented: SourceFile }, symbol: TsSymbol, type: Type): ApiEntry | null {
		const signature = this._checker.getSignaturesOfType(type, SignatureKind.Call).at(0);
		if (signature === undefined) {
			return null;
		}
		const { moduleSpecifier, documented } = origin;
		// The caller kept only symbols with a value declaration, and a signature always has a first parameter type (an
		// empty one for a component without props): the filters only satisfy the checker API's optional results.
		const declarations = [symbol.valueDeclaration?.resolve(this._project)].filter((found): found is Node => found !== undefined);
		// Destructured defaults are the component's own and win; the imported ones fill in what it does not destructure.
		const defaults = new Map(
			declarations.flatMap((declaration: Node): [string, string][] => [
				...this.importedDefaultsOf([declaration.getSourceFile(), documented]),
				...this.patternDefaultsOf(declaration),
			]),
		);
		const inherits = new Set<string>();
		const props = [this._checker.getParameterType(signature, 0)]
			.filter((found): found is Type => found !== undefined)
			.flatMap((propsType: Type): readonly TsSymbol[] => this._checker.getPropertiesOfType(propsType))
			.map((prop: TsSymbol): ApiProp | null => this.propOf(prop, defaults, inherits))
			.filter((prop: ApiProp | null): prop is ApiProp => prop !== null);
		return {
			name,
			kind: "component",
			module: moduleSpecifier,
			description: oneParagraph(this._checker.getDocumentationCommentOfSymbol(symbol)),
			props,
			inherits: [...inherits].sort(),
			signature: null,
		};
	}

	private callableEntry(name: string, kind: ApiEntryKind, moduleSpecifier: string, symbol: TsSymbol, type: Type): ApiEntry | null {
		if (this._checker.getSignaturesOfType(type, SignatureKind.Call).length === 0) {
			return null;
		}
		return {
			name,
			kind,
			module: moduleSpecifier,
			description: oneParagraph(this._checker.getDocumentationCommentOfSymbol(symbol)),
			props: [],
			inherits: [],
			signature: clipType(this._checker.typeToString(type)),
		};
	}
}
