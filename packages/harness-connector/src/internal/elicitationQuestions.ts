import { Option, Schema } from "effect";

import type { UserInputOption, UserInputQuestion, UserInputValueType } from "../types";

const TitledOption = Schema.Struct({ const: Schema.String, title: Schema.optional(Schema.String) });

const PropertySchema = Schema.Struct({
  type: Schema.optional(Schema.String),
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.String),
  format: Schema.optional(Schema.String),
  enum: Schema.optional(Schema.Array(Schema.String)),
  enumNames: Schema.optional(Schema.Array(Schema.String)),
  oneOf: Schema.optional(Schema.Array(TitledOption)),
  items: Schema.optional(
    Schema.Struct({
      enum: Schema.optional(Schema.Array(Schema.String)),
      anyOf: Schema.optional(Schema.Array(TitledOption)),
    }),
  ),
});
type PropertySchema = typeof PropertySchema.Type;

const ObjectSchema = Schema.Struct({
  properties: Schema.Record(Schema.String, Schema.Unknown),
  required: Schema.optional(Schema.Array(Schema.String)),
});

const decodeObject = Schema.decodeUnknownOption(ObjectSchema);
const decodeProperty = Schema.decodeUnknownOption(PropertySchema);

/** Typed values an MCP elicitation response carries, per the MCP `ElicitResult` content shape. */
type ElicitationValue = string | number | boolean;

export type ElicitationContent = Record<string, ElicitationValue | string[]>;

const BOOLEAN_OPTIONS: UserInputOption[] = [
  { value: "true", label: "Yes", description: null },
  { value: "false", label: "No", description: null },
];

function plainOptions(values: readonly string[], labels: readonly string[] | undefined): UserInputOption[] {
  return values.map((value, index) => ({ value, label: labels?.[index] ?? value, description: null }));
}

function titledOptions(values: readonly (typeof TitledOption.Type)[]): UserInputOption[] {
  return values.map((option) => ({ value: option.const, label: option.title ?? option.const, description: null }));
}

function valueType(property: PropertySchema): UserInputValueType {
  if (property.type === "number" || property.type === "integer" || property.type === "boolean") return property.type;
  return "string";
}

function propertyOptions(property: PropertySchema): UserInputOption[] {
  if (property.type === "boolean") return BOOLEAN_OPTIONS;
  if (property.oneOf) return titledOptions(property.oneOf);
  if (property.enum) return plainOptions(property.enum, property.enumNames);
  if (property.items?.anyOf) return titledOptions(property.items.anyOf);
  if (property.items?.enum) return plainOptions(property.items.enum, undefined);
  return [];
}

/** Turns an MCP elicitation `requestedSchema` (a flat object of primitive fields) into questions. */
export function elicitationSchemaToQuestions(schema: unknown): UserInputQuestion[] {
  const object = decodeObject(schema);
  if (Option.isNone(object)) return [];
  const required = new Set(object.value.required ?? []);
  return Object.entries(object.value.properties).flatMap(([name, raw]) => {
    const property = decodeProperty(raw);
    if (Option.isNone(property)) return [];
    const options = propertyOptions(property.value);
    const label = property.value.title ?? name;
    return [
      {
        id: name,
        header: label,
        question: property.value.description ?? label,
        options,
        isMultiSelect: property.value.type === "array",
        allowsOther: options.length === 0,
        isSecret: property.value.format === "password",
        isRequired: required.has(name),
        valueType: valueType(property.value),
      },
    ];
  });
}

function typedValue(question: UserInputQuestion, value: string): ElicitationValue {
  if (question.valueType === "boolean") return value === "true";
  if (question.valueType === "number" || question.valueType === "integer") return Number(value);
  return value;
}

/** Converts string answers back into the typed `content` object an elicitation response carries. */
export function answersToElicitationContent(
  questions: readonly UserInputQuestion[],
  answers: Record<string, string[]>,
): ElicitationContent {
  const content: ElicitationContent = {};
  for (const question of questions) {
    const values = (answers[question.id] ?? []).filter((value) => value.length > 0);
    if (values.length === 0) continue;
    content[question.id] = question.isMultiSelect ? values : typedValue(question, values[0] ?? "");
  }
  return content;
}
