import { APP_LANGUAGES } from "../../language/app-languages";
import { BUILD_INFO_LABELS } from "../labels";

describe("the build line's words", () => {
	it.each(APP_LANGUAGES)("name the version with and without its build number, the build type and the moment (%s)", (language) => {
		const labels = BUILD_INFO_LABELS[language];

		expect(labels.version("1.2.3", "45")).toContain("45");
		expect(labels.version("1.2.3", null)).toContain("1.2.3");
		expect(labels.version("1.2.3", null)).not.toContain("(");
		expect(labels.summary(labels.kinds.preview, "1.2.3")).toContain(labels.kinds.preview);
		expect(labels.moment(labels.moments.built, "5 Nov 2026")).toContain("5 Nov 2026");
	});
});
