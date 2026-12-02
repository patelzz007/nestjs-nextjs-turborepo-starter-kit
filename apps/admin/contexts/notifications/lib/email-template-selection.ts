import { LIST_SLOT_INDEX, type EmailTemplateKey, type EmailTemplateMeta } from "@workspace/shared";

/**
 * The template `/emails/templates` shows: the one the URL names, otherwise the first the API lists (none while the list
 * is empty). The server page prefetches this template's preview and the client view selects it, so both read it here.
 */
export function selectedEmailTemplateKey(requested: EmailTemplateKey | undefined, templates: readonly EmailTemplateMeta[]): EmailTemplateKey | undefined {
	return requested ?? templates[LIST_SLOT_INDEX.first]?.key;
}
