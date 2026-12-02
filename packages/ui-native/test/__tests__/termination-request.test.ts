import { answerToTerminationRequest } from "../termination-request";

function letsGo(): boolean {
	return true;
}

function keeps(): boolean {
	return false;
}

function answersInWords(): string {
	return "no";
}

describe("answerToTerminationRequest", () => {
	it("returns whether the view lets go of its touch", () => {
		expect(answerToTerminationRequest({ props: { onResponderTerminationRequest: letsGo } })).toBe(true);
		expect(answerToTerminationRequest({ props: { onResponderTerminationRequest: keeps } })).toBe(false);
	});

	it("refuses a view with no answer, or an answer that is not yes or no", () => {
		expect(() => answerToTerminationRequest({ props: {} })).toThrow();
		expect(() => answerToTerminationRequest({ props: { onResponderTerminationRequest: answersInWords } })).toThrow();
	});
});
