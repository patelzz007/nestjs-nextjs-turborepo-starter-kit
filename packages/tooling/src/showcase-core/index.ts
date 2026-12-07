// The parts every component-showcase generator shares (the web's apps/admin
// scripts/showcase-*.ts and the mobile's `@workspace/tooling/mobile-showcase`):
//
//   naming.ts         slug → TypeScript name, unique feature anchors
//   markdown.ts       the overview.md / docs.md format, parsed and checked
//   api-extractor.ts  a kit's API reference, read from its TypeScript
//
// **Design:** one implementation, many generators (Don't Repeat Yourself at the
// right layer): each app keeps what is truly its own — file layout, manifest
// rules, generated module shapes and the platform's inheritance policy — and
// injects it (Dependency Inversion), so this package never imports an app.

export {
	cvaDefaultsOf,
	clipType,
	defaultFitsType,
	KitApiReader,
	orderEntries,
	propsFallbacksOf,
	uniqueByName,
	type ApiEntry,
	type ApiEntryKind,
	type ApiProp,
	type ComponentApi,
	type InheritancePolicy,
} from "./api-extractor.ts";
export {
	fencedBlocksOf,
	faqOf,
	listItemsOf,
	parseDocs,
	parseOverview,
	sectionsOf,
	type MarkdownSection,
	type ParsedDocs,
	type ShowcaseFaqEntry,
	type ShowcaseFences,
	type ShowcaseOverview,
} from "./markdown.ts";
export { pascalCaseOf, uniqueAnchors } from "./naming.ts";
