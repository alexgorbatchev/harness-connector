import { describe, expect, it } from "bun:test";

import { answersToElicitationContent, elicitationSchemaToQuestions } from "../elicitationQuestions";

describe("elicitationSchemaToQuestions", () => {
  it("maps titled enums, multi-select arrays, and password strings", () => {
    const questions = elicitationSchemaToQuestions({
      type: "object",
      properties: {
        region: { type: "string", oneOf: [{ const: "us", title: "United States" }] },
        tags: { type: "array", items: { enum: ["a", "b"] } },
        token: { type: "string", format: "password", description: "API token" },
      },
    });

    expect(
      questions.map((question) => [question.id, question.isMultiSelect, question.isSecret, question.options]),
    ).toEqual([
      ["region", false, false, [{ value: "us", label: "United States", description: null }]],
      [
        "tags",
        true,
        false,
        [
          { value: "a", label: "a", description: null },
          { value: "b", label: "b", description: null },
        ],
      ],
      ["token", false, true, []],
    ]);
  });

  it("returns no questions for a schema without properties", () => {
    expect(elicitationSchemaToQuestions(undefined)).toEqual([]);
  });
});

describe("answersToElicitationContent", () => {
  it("types answers and drops empty optional fields", () => {
    const questions = elicitationSchemaToQuestions({
      type: "object",
      properties: {
        count: { type: "number" },
        tags: { type: "array", items: { enum: ["a", "b"] } },
        note: { type: "string" },
      },
    });

    expect(answersToElicitationContent(questions, { count: ["2.5"], tags: ["a", "b"], note: [""] })).toEqual({
      count: 2.5,
      tags: ["a", "b"],
    });
  });
});
