import { Option, Schema } from "effect";

import type { UserInputQuestion, UserInputResponse } from "../types";

const AskUserQuestionInput = Schema.Struct({
  questions: Schema.Array(
    Schema.Struct({
      question: Schema.String,
      header: Schema.String,
      multiSelect: Schema.optional(Schema.Boolean),
      options: Schema.Array(Schema.Struct({ label: Schema.String, description: Schema.optional(Schema.String) })),
    }),
  ),
});

const decodeInput = Schema.decodeUnknownOption(AskUserQuestionInput);

/**
 * Maps Claude's `AskUserQuestion` tool input to questions. The tool keys answers by question text, so
 * the text doubles as the question id; Claude Code always offers a free-text "Other" answer.
 */
export function askUserQuestionQuestions(input: Record<string, unknown>): UserInputQuestion[] {
  const decoded = decodeInput(input);
  if (Option.isNone(decoded)) return [];
  return decoded.value.questions.map((question) => ({
    id: question.question,
    header: question.header,
    question: question.question,
    options: question.options.map((option) => ({
      value: option.label,
      label: option.label,
      description: option.description ?? null,
    })),
    isMultiSelect: question.multiSelect === true,
    allowsOther: true,
    isSecret: false,
    isRequired: true,
    valueType: "string",
  }));
}

/** Builds the `answers` field Claude expects back: question text to comma-joined answer labels. */
export function askUserQuestionAnswers(
  questions: readonly UserInputQuestion[],
  response: UserInputResponse,
): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const question of questions) {
    const values = (response.answers[question.id] ?? []).filter((value) => value.length > 0);
    if (values.length > 0) answers[question.id] = values.join(", ");
  }
  return answers;
}
