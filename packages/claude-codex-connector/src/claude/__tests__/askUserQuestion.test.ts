import { describe, expect, it } from "bun:test";

import { askUserQuestionAnswers, askUserQuestionQuestions } from "../askUserQuestion";

describe("askUserQuestion", () => {
  it("keys questions by their text and joins multi-select answers", () => {
    const questions = askUserQuestionQuestions({
      questions: [
        {
          question: "Which features?",
          header: "Features",
          multiSelect: true,
          options: [
            { label: "Auth", description: "Sign-in" },
            { label: "Billing", description: "Payments" },
          ],
        },
      ],
    });

    expect(questions.map((question) => [question.id, question.isMultiSelect, question.allowsOther])).toEqual([
      ["Which features?", true, true],
    ]);
    expect(
      askUserQuestionAnswers(questions, { action: "submit", answers: { "Which features?": ["Auth", "Billing"] } }),
    ).toEqual({
      "Which features?": "Auth, Billing",
    });
  });
});
