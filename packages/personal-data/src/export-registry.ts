// ============================================
// export-registry.ts — "Download my data" assembled from every module, without importing any
// ============================================
// Design: Registry + Plugin (Open/Closed: a new module adds an exporter, never edits the export use case). The rule
// for a section name is injected (`parseSection`), because it becomes a file name in the archive.

import type { JsonValue } from "@kit/core/contracts";

/** What one section of a person's export holds: its rows (as API-shaped JSON) and how many records they are. */
export interface PersonalDataSectionContent {
	readonly records: number;
	readonly data: JsonValue;
}

/**
 * One part of "Download my data". It must read under the person's own access rules, so an export can only ever
 * contain what that person may read, and it never includes secrets (password hashes, 2FA secrets, tokens).
 */
export interface PersonalDataExporter<TSubject, TSection extends string = string> {
	/** The section's name, also its file in the archive (`<name>.json`). */
	readonly section: TSection;
	/** One line a person can read: what the section holds. */
	readonly description: string;
	export(subject: TSubject): Promise<PersonalDataSectionContent>;
}

/**
 * Every module registers its exporter here, so the export is assembled without importing any module.
 *
 * **How to use:** `new PersonalDataExportRegistry<Subject, Section>((name) => SectionSchema.parse(name))`; modules call
 * `register`, the export use case reads `exporters()`.
 * **Where to use:** the privacy / data-export feature.
 * **Design:** Registry (plugin points), fail-fast on duplicates; the section rule is a Strategy.
 */
export class PersonalDataExportRegistry<TSubject, TSection extends string = string> {
	private readonly _bySection: Map<TSection, PersonalDataExporter<TSubject, TSection>> = new Map<TSection, PersonalDataExporter<TSubject, TSection>>();
	private readonly _parseSection: (section: string) => TSection;

	/**
	 * An empty registry using `parseSection` to vet each section name.
	 *
	 * **How to use:** see the class.
	 * **Where to use:** the composition root (a singleton provider).
	 * **Design:** constructor injection of the naming rule.
	 */
	public constructor(parseSection: (section: string) => TSection) {
		this._parseSection = parseSection;
	}

	/**
	 * Adds one module's exporter; a second exporter for the same section is a wiring error.
	 *
	 * **How to use:** `registry.register({ section: "rewards", description: "…", export: (subject) => … })`.
	 * **Where to use:** each module's start-up.
	 * **Design:** plugin registration, fail fast.
	 */
	public register(exporter: PersonalDataExporter<TSubject, TSection>): void {
		const section = this._parseSection(exporter.section);
		if (this._bySection.has(section)) {
			throw new Error(`Two exporters claim the personal-data section "${section}"`);
		}
		this._bySection.set(section, exporter);
	}

	/**
	 * Every registered exporter, by section name (a stable order for the archive and its manifest).
	 *
	 * **How to use:** `for (const exporter of registry.exporters()) archive.add(exporter.section, await exporter.export(subject))`.
	 * **Where to use:** the export use case.
	 * **Design:** read-only snapshot, deterministic order.
	 */
	public exporters(): readonly PersonalDataExporter<TSubject, TSection>[] {
		return [...this._bySection.values()].sort((left, right): number => left.section.localeCompare(right.section));
	}
}
