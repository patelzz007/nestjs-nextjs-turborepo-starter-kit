/**
 * `workspace/restricted-syntax` selectors (esquery, the same syntax ESLint's
 * `no-restricted-syntax` used) for type safety (rules/00), runtime validation
 * (rules/28), array-index readability (rules/27) and tenancy naming (ADR 062).
 * Applied to every TypeScript file.
 */

/**
 * The exhaustiveness positions where `never` is the only honest type, shared by the strict selector and the
 * Effect variant (DRY: one definition of "an exhaustiveness check"):
 *   - the parameter and return type of `function assertNever…(value: never): never`;
 *   - the key-exhaustiveness guard `Record<Exclude<keyof X, keyof Y>, never>`
 *     (rejects keys outside a set — the signature zod's own `.pick()` requires).
 */
const NEVER_EXHAUSTIVENESS_EXEMPTIONS = [
	":not(FunctionDeclaration[id.name=/^assertNever/] > Identifier > TSTypeAnnotation > TSNeverKeyword)",
	":not(FunctionDeclaration[id.name=/^assertNever/] > TSTypeAnnotation.returnType > TSNeverKeyword)",
	":not(TSTypeReference[typeName.name='Record'][typeArguments.params.length=2][typeArguments.params.0.typeName.name='Exclude'] > TSTypeParameterInstantiation > TSNeverKeyword:last-child)",
];

/**
 * Effect's own type constructors, written qualified (`Effect.Effect<A, never, R>`, `Layer.Layer<…>`). In these
 * `never` is Effect's spelling of "no error" or "no requirement" — the library gives it no other name — so the
 * Effect kits (decision E2, ADR "Effect at the vendor edge") may write it there and nowhere else.
 */
const EFFECT_TYPE_NAMESPACES = "Effect|Layer|Stream|Schedule|Channel|Sink|ManagedRuntime|Exit|Fiber|Queue|Deferred|Ref|Request|Pool|Cache";

/** The extra exemption of the Effect variant: `never` as a direct type argument of a qualified Effect type. */
const NEVER_EFFECT_TYPE_ARGUMENT_EXEMPTION = `:not(TSTypeReference[typeName.type='TSQualifiedName'][typeName.left.name=/^(${EFFECT_TYPE_NAMESPACES})$/] > TSTypeParameterInstantiation > TSNeverKeyword)`;

/** The `never` ban outside exhaustiveness checks (every package). */
const NEVER_SELECTOR = {
	selector: `TSNeverKeyword${NEVER_EXHAUSTIVENESS_EXEMPTIONS.join("")}`,
	message:
		"The `never` type is banned (rules/00-non-negotiables.md) outside an exhaustiveness check: `function assertNever…(value: never): never` or a `Record<Exclude<…>, never>` key guard.",
};

/** The `never` ban of an Effect kit: the same, plus `never` as a type argument of a qualified Effect type. */
const EFFECT_NEVER_SELECTOR = {
	selector: `TSNeverKeyword${NEVER_EXHAUSTIVENESS_EXEMPTIONS.join("")}${NEVER_EFFECT_TYPE_ARGUMENT_EXEMPTION}`,
	message:
		"The `never` type is banned (rules/00-non-negotiables.md) outside an exhaustiveness check (`assertNever…`, `Record<Exclude<…>, never>`) and, in an Effect kit, outside a type argument of a qualified Effect type (`Effect.Effect<A, never, R>`, `Layer.Layer<…>`).",
};

const TYPE_SAFETY_SELECTORS = [
	{
		selector: "TSAsExpression > TSTypeReference.typeAnnotation[typeName.name='const']",
		message: "`as const` is banned (rules/00-non-negotiables.md). Declare the literal type explicitly: a typed tuple, an explicit union, or `satisfies`.",
	},
	{
		selector: "TSTypeAssertion > TSTypeReference.typeAnnotation[typeName.name='const']",
		message: "`<const>` assertions are banned (rules/00-non-negotiables.md). Declare the literal type explicitly instead.",
	},
	{
		selector: "CallExpression[callee.type='MemberExpression'][callee.object.name='z'][callee.property.name=/^(any|unknown|never)$/]",
		message: "`z.any()` / `z.unknown()` / `z.never()` are banned (rules/00-non-negotiables.md). Describe the real shape with a precise schema.",
	},
	// An argumentless `z.custom<T>()` accepts EVERYTHING and only claims type T:
	// a hidden cast. Give it a real predicate, or use a real schema.
	{
		selector: "CallExpression[callee.type='MemberExpression'][callee.object.name='z'][callee.property.name='custom'][arguments.length=0]",
		message:
			"`z.custom<T>()` without a predicate is an unchecked cast (rules/00-non-negotiables.md). Pass a type-guard predicate, `z.instanceof(Class)`, or a real schema (e.g. `DataValueSchema`).",
	},
	// React-query cache keys come from the endpoint registry (`apiRouter.…scopeKey()` / `.queryKey()`),
	// never from a hand-typed array: a literal key silently stops matching when the real key changes.
	{
		selector:
			"CallExpression[callee.property.name=/^(invalidateQueries|removeQueries|refetchQueries|cancelQueries|resetQueries|setQueryData|getQueryData|getQueriesData|setQueriesData|isFetching)$/] > ObjectExpression > Property[key.name='queryKey'] > ArrayExpression",
		message: "Do not hand-type a query key. Use the endpoint registry: `apiRouter.<group>.<leaf>.scopeKey(scope)` to invalidate, `.queryKey(input)` for one entry.",
	},
	{
		selector: "CallExpression[callee.property.name=/^(setQueryData|getQueryData)$/] > ArrayExpression:first-child",
		message: "Do not hand-type a query key. Use the endpoint registry: `apiRouter.<group>.<leaf>.queryKey(input)`.",
	},
	// `unknown` type keyword. Two positions are exempt because the language
	// gives the value no other type: a `catch (error: unknown)` clause
	// parameter and the first parameter of a `.catch((error: unknown) => …)`
	// callback. Everywhere else, describe the real type (or parse with zod).
	{
		selector:
			"TSUnknownKeyword:not(CatchClause > Identifier.param > TSTypeAnnotation > TSUnknownKeyword):not(CallExpression[callee.property.name='catch'] > :function > Identifier:first-child > TSTypeAnnotation > TSUnknownKeyword)",
		message:
			"The `unknown` type is banned (rules/00-non-negotiables.md) outside a catch-clause / `.catch()` error parameter. Use the real type, or parse the value with a zod schema at the boundary.",
	},
	// `never` type keyword: see NEVER_SELECTOR (and EFFECT_NEVER_SELECTOR for the Effect kits).
];

// Runtime type checks belong to zod (rules/28). The runtime `typeof` operator is
// banned outright — type-position `typeof X` (`z.infer<typeof Schema>`) is a
// different AST node (TSTypeQuery) and stays allowed.
const RUNTIME_VALIDATION_SELECTORS = [
	{
		selector: "UnaryExpression[operator='typeof']",
		message:
			"The runtime `typeof` operator is banned (rules/28-runtime-validation.md). Parse with a zod schema, or narrow with a zod-backed guard from `@workspace/shared` (`isStringPrimitive`, `isArrayValue`, `hasGlobalValue`, …).",
	},
	{
		selector: "CallExpression[callee.object.name='Array'][callee.property.name='isArray']",
		message:
			"`Array.isArray` is banned (rules/28-runtime-validation.md). Use `z.array(...)` at the boundary, or `isArrayValue` from `@workspace/shared` for an in-process union.",
	},
	{
		selector: "MemberExpression[object.object.name='Object'][object.property.name='prototype'][property.name='toString']",
		message: "`Object.prototype.toString` tag sniffing is a hand-rolled type check (rules/28-runtime-validation.md). Use a zod schema instead.",
	},
];

// Positions in a list are named, never magic numbers (rules/27).
const ARRAY_INDEX_SELECTORS = [
	{
		selector: "MemberExpression[computed=true][property.type='Literal'][property.raw=/^[0-9]+$/]",
		message:
			"Numeric-literal index access (`items[0]`) is banned (rules/27-array-index-readability.md). Destructure (`const [first] = items`), use a named key (`items[LIST_SLOT_INDEX.first]` / a domain index map), or a named RegExp capture group (`match.groups`).",
	},
];

// The isolation boundary is a "tenant" in code (ADR 062, multi-tenancy plan D16 and MT-08); the
// "organization" names it replaced must not come back. Identifiers only: a string literal stays
// allowed, so UI copy and web-platform tokens (`autoComplete="organization"`) are unaffected.
const TENANCY_NAMING_SELECTORS = [
	{
		selector: "Identifier[name=/[Oo]rgani[sz]ation/]",
		message:
			'Name the isolation boundary a tenant (ADR 062): `Tenant`, `tenantId`, `TenantMembership`, not `Organization`. Only UI copy (a string literal) may say "organization".',
	},
];

/** The selectors every variant shares; only the `never` selector differs between them. */
const SHARED_SELECTORS = [...TYPE_SAFETY_SELECTORS, ...RUNTIME_VALIDATION_SELECTORS, ...ARRAY_INDEX_SELECTORS, ...TENANCY_NAMING_SELECTORS];

/** Every restricted-syntax selector, as one `workspace/restricted-syntax` rule entry. */
export const restrictedSyntaxRules = ["error", ...SHARED_SELECTORS, NEVER_SELECTOR];

/**
 * The restricted-syntax rule of an Effect kit (decision E2): identical to {@link restrictedSyntaxRules} except that
 * `never` may also be a type argument of a qualified Effect type. Applied only by `publicEffectPackageConfig`.
 *
 * Design: OCP — the Effect variant extends the strict rule by one exemption instead of editing it for everyone.
 */
export const effectRestrictedSyntaxRules = ["error", ...SHARED_SELECTORS, EFFECT_NEVER_SELECTOR];
