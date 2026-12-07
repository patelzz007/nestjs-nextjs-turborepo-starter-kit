import { Injectable } from "@nestjs/common";
import { PersonalDataExportRegistry as KitPersonalDataExportRegistry, type PersonalDataExporter as KitPersonalDataExporter } from "@kit/personal-data";
import { PersonalDataSectionNameSchema } from "@workspace/shared";

import type { ActorContext } from "../actor-context";

// The registry is @kit/personal-data's; here it is bound to this product's actor and section-name rule (ADR 077).

/** Whose data an export is: the signed-in person (checked by the privacy context before any exporter runs). */
export interface PersonalDataSubject {
	/** Their own actor: exporters read under its RLS context. */
	readonly actor: ActorContext;
	readonly userId: string;
}

/** One context's part of "Download my data", read under the person's own RLS context. */
export type PersonalDataExporter = KitPersonalDataExporter<PersonalDataSubject>;

/**
 * Every context registers its exporter here from its module's `onModuleInit`; the privacy context assembles the
 * export. A section name passes the shared `PersonalDataSectionNameSchema` (it becomes a file name in the archive).
 */
@Injectable()
export class PersonalDataExportRegistry extends KitPersonalDataExportRegistry<PersonalDataSubject> {
	public constructor() {
		super((section: string): string => PersonalDataSectionNameSchema.parse(section));
	}
}
