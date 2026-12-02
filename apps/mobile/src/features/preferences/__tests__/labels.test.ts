import { APP_LANGUAGES } from "../../language/app-languages";
import { PREFERENCES_LABELS } from "../labels";

describe("the preferences' words", () => {
	it.each(APP_LANGUAGES)("name the new setting in every confirmation (%s)", (language) => {
		const { messages } = PREFERENCES_LABELS[language];

		expect(messages.themeChanged("Harbour")).toContain("Harbour");
		expect(messages.drawerStyleChanged("Soft")).toContain("Soft");
		expect(messages.languageChanged("Bahasa Melayu")).toContain("Bahasa Melayu");
	});
});
