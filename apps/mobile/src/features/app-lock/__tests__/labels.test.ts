import { APP_LANGUAGES } from "../../language/app-languages";
import { APP_LOCK_LABELS } from "../labels";

describe("the app lock's words", () => {
	it.each(APP_LANGUAGES)("name the locked app in its title (%s)", (language) => {
		expect(APP_LOCK_LABELS[language].lock.title("Starter")).toContain("Starter");
	});
});
