/**
 * `workspace/require-design-doc` — every function, class, method, constructor, accessor and module-level function
 * value carries a documentation block that says which OOP / SOLID principle it follows (rules/21, the owner's
 * decision E7 of 2026-12-04).
 *
 * A declaration's block is the `/** … *\/` comment directly before it (before its `export` when exported, before its
 * decorators when decorated). Every declaration's block must contain each of `every` (default `**Design:**`);
 * an exported one — an exported function, class or module-level function value, or a non-private member of an
 * exported class — must also contain each of `exported` (default `**How to use:**` and `**Where to use:**`).
 *
 * Not checked: overload signatures (no body), callbacks passed as arguments, object-literal methods, and functions
 * nested inside other functions (their enclosing declaration documents them).
 *
 * Design: SRP — finds the block and checks its markers, nothing else; OCP — the markers are options, so the standard
 * can grow without editing the rule.
 */

/** The default markers every block needs, and the extra ones an exported declaration's block needs. */
const DEFAULT_EVERY = ["**Design:**"];
const DEFAULT_EXPORTED = ["**How to use:**", "**Where to use:**"];

/** The export statement wrapping a declaration, or null. */
function exportWrapperOf(node) {
	const { parent } = node;
	return parent?.type === "ExportNamedDeclaration" || parent?.type === "ExportDefaultDeclaration" ? parent : null;
}

/** The `/** … *\/` block directly before `anchor`, or null when the nearest comment is not one. */
function documentationOf(sourceCode, anchor) {
	const last = sourceCode.getCommentsBefore(anchor).at(-1);
	return last?.type === "Block" && last.value.startsWith("*") ? last.value : null;
}

/** A readable name for the report: `function foo`, `class Foo`, `method Foo.bar`, `constructor of Foo`. */
function describe(node) {
	switch (node.type) {
		case "FunctionDeclaration":
			return `function ${node.id?.name ?? "(default)"}`;
		case "ClassDeclaration":
			return `class ${node.id?.name ?? "(default)"}`;
		case "VariableDeclarator":
			return `function value ${node.id.name}`;
		default: {
			const owner = node.parent?.parent?.id?.name ?? "(anonymous class)";
			if (node.kind === "constructor") {
				return `constructor of ${owner}`;
			}
			const key = node.key?.type === "PrivateIdentifier" ? `#${node.key.name}` : (node.key?.name ?? node.key?.value ?? "(expression)");
			const name = node.computed ? `[${key}]` : key;
			return `${node.kind === "method" ? "method" : `${node.kind}ter`} ${owner}.${name}`;
		}
	}
}

/** Whether a class member is part of an exported class's public surface. */
function isExportedMember(member) {
	const classNode = member.parent?.parent;
	const classExported = classNode !== undefined && exportWrapperOf(classNode) !== null;
	return classExported && member.accessibility !== "private" && member.key?.type !== "PrivateIdentifier";
}

/** Whether a variable declarator sits at module level (directly, or inside an `export`). */
function isModuleLevel(declarator) {
	const declaration = declarator.parent;
	const owner = declaration?.parent;
	return owner?.type === "Program" || (owner?.type === "ExportNamedDeclaration" && owner.parent?.type === "Program");
}

const FUNCTION_VALUES = new Set(["ArrowFunctionExpression", "FunctionExpression"]);
const FUNCTION_NODES = new Set(["FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression"]);

/** Whether a node sits inside a function body (its enclosing declaration documents it). */
function isNestedInFunction(node) {
	for (let ancestor = node.parent; ancestor !== undefined && ancestor !== null; ancestor = ancestor.parent) {
		if (FUNCTION_NODES.has(ancestor.type)) {
			return true;
		}
	}
	return false;
}

const requireDesignDoc = {
	meta: {
		type: "suggestion",
		docs: { description: "Require a documentation block with the OOP / SOLID design note on every function, class and method." },
		schema: [
			{
				type: "object",
				properties: {
					every: { type: "array", items: { type: "string" }, uniqueItems: true },
					exported: { type: "array", items: { type: "string" }, uniqueItems: true },
				},
				additionalProperties: false,
			},
		],
		messages: {
			missingBlock: "{{what}} has no documentation block. Add a /** … */ block that says what it does and its {{markers}} (rules/21, decision E7).",
			missingMarker: "{{what}}'s documentation block has no {{marker}} line (rules/21, decision E7).",
		},
	},
	create(context) {
		const [options = {}] = context.options;
		const every = options.every ?? DEFAULT_EVERY;
		const exportedMarkers = options.exported ?? DEFAULT_EXPORTED;
		const { sourceCode } = context;

		/** Reports what `node`'s block (found before `anchor`) lacks. */
		function check(node, anchor, exported) {
			const required = exported ? [...every, ...exportedMarkers] : every;
			const what = describe(node);
			const block = documentationOf(sourceCode, anchor);
			if (block === null) {
				context.report({ node, messageId: "missingBlock", data: { what, markers: required.join(", ") } });
				return;
			}
			for (const marker of required.filter((candidate) => !block.includes(candidate))) {
				context.report({ node, messageId: "missingMarker", data: { what, marker } });
			}
		}

		/**
		 * A function or class declaration: anchored at its `export` when it has one, or at its first decorator when
		 * that comes first (`@Injectable()\nexport class …` puts the decorator before the `export`, so the block sits
		 * above the decorator).
		 */
		function checkDeclaration(node) {
			const wrapper = exportWrapperOf(node);
			const anchor = wrapper ?? node;
			const [firstDecorator] = node.decorators ?? [];
			const decoratorFirst = firstDecorator !== undefined && firstDecorator.range[0] < anchor.range[0];
			check(node, decoratorFirst ? firstDecorator : anchor, wrapper !== null);
		}

		/** A class member with a body (overload signatures and abstract members without one are skipped). */
		function checkMember(member) {
			if (member.value?.body === null || member.value?.body === undefined) {
				return;
			}
			check(member, member, isExportedMember(member));
		}

		return {
			FunctionDeclaration(node) {
				if (node.body !== null && node.body !== undefined && !isNestedInFunction(node)) {
					checkDeclaration(node);
				}
			},
			ClassDeclaration: checkDeclaration,
			MethodDefinition: checkMember,
			VariableDeclarator(node) {
				if (node.init === null || !FUNCTION_VALUES.has(node.init.type) || !isModuleLevel(node) || node.id.type !== "Identifier") {
					return;
				}
				const declaration = node.parent;
				const wrapper = exportWrapperOf(declaration);
				check(node, wrapper ?? declaration, wrapper !== null);
			},
		};
	},
};

export default requireDesignDoc;
