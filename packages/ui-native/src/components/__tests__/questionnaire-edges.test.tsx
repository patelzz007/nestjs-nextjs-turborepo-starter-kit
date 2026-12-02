import { fireEvent, render, screen } from "@testing-library/react-native";
import * as React from "react";

import { Questionnaire, type QuestionnaireAnswers, type QuestionnaireQuestion } from "../questionnaire";

const QUESTIONS: readonly QuestionnaireQuestion[] = [
	{
		key: "tools",
		title: "Which tools do you use?",
		step: "Tools",
		description: "Pick all that apply.",
		type: "multiple",
		optional: true,
		writeIn: "Another tool",
		choices: [
			{ value: "git", label: "Git" },
			{ value: "jira", label: "Jira" },
		],
	},
	{ key: "plan", title: "Which plan?", choices: [{ value: "free", label: "Free" }] },
];

function Harness({ onAnswers }: { readonly onAnswers: (answers: QuestionnaireAnswers) => void }): React.JSX.Element {
	const [answers, setAnswers] = React.useState<QuestionnaireAnswers>({});
	const change = React.useCallback(
		(next: QuestionnaireAnswers): void => {
			setAnswers(next);
			onAnswers(next);
		},
		[onAnswers],
	);
	return <Questionnaire questions={QUESTIONS} answers={answers} onAnswersChange={change} onSubmit={jest.fn()} progress="segments" />;
}

describe("Questionnaire at its edges", () => {
	it("draws nothing to answer when no question applies", async () => {
		await render(<Questionnaire questions={[]} answers={{}} onAnswersChange={jest.fn()} onSubmit={jest.fn()} testID="survey" />);

		expect(screen.getByTestId("survey")).toBeOnTheScreen();
		expect(screen.queryByRole("header")).toBeNull();
	});

	it("names its step in the segments, unticks a choice, keeps the ticks beside a written answer, skips to the next question and steps back", async () => {
		const onAnswers = jest.fn();
		await render(<Harness onAnswers={onAnswers} />);

		expect(screen.getByText("1 of 2 · Tools")).toBeOnTheScreen();
		expect(screen.getByText("Pick all that apply.")).toBeOnTheScreen();
		await fireEvent.press(screen.getByRole("checkbox", { name: "Git" }));
		await fireEvent.press(screen.getByRole("checkbox", { name: "Jira" }));
		await fireEvent.press(screen.getByRole("checkbox", { name: "Git" }));
		await fireEvent.changeText(screen.getByLabelText("Another tool"), "Linear");
		expect(onAnswers).toHaveBeenLastCalledWith({ tools: { values: ["jira"], text: "Linear", skipped: false } });

		await fireEvent.press(screen.getByRole("button", { name: "Skip" }));

		expect(screen.getByText("2 of 2 · Which plan?")).toBeOnTheScreen();
		expect(onAnswers).toHaveBeenLastCalledWith({ tools: { values: [], text: "", skipped: true } });

		await fireEvent.press(screen.getByRole("button", { name: "Back" }));
		expect(screen.getByText("1 of 2 · Tools")).toBeOnTheScreen();
	});
});
