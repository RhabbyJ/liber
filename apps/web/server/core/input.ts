import type { z } from "zod";
import { PERSON_FIELD } from "../../lib/whose-tab";
import { AppError, invalid } from "./errors";

type Node = { def?: { in?: Node; innerType?: Node; options?: Node[]; out?: Node; shape?: Record<string, Node>; type?: string } };

/** A form as an object for a zod schema: fields the schema has as a list keep every value, others the first. */
export function formObject(form: FormData, schema: z.ZodType) {
  const shape = objectShape(schema as unknown as Node);
  const result: Record<string, FormDataEntryValue | FormDataEntryValue[]> = {};
  for (const name of new Set(form.keys())) {
    if (name.startsWith("$ACTION") || name === PERSON_FIELD) continue;
    result[name] = isList(shape[name]) ? form.getAll(name) : form.get(name)!;
  }
  // An empty group of checkboxes sends nothing; the schema still sees that nothing was chosen.
  for (const [name, node] of Object.entries(shape)) if (isList(node) && !(name in result)) result[name] = [];
  return result;
}

/** What a wrapper checks in the end. z.preprocess() is a pipe whose first half only prepares the value. */
const inner = ({ def }: Node) => def?.innerType ?? (def?.in?.def?.type === "transform" ? def.out : def?.in);

function objectShape(node: Node | undefined): Record<string, Node> {
  if (!node?.def) return {};
  if (node.def.options) return Object.assign({}, ...node.def.options.map(objectShape)) as Record<string, Node>;
  return node.def.shape ?? objectShape(inner(node));
}

function isList(node: Node | undefined): boolean {
  if (!node?.def) return false;
  return node.def.type === "array" || isList(inner(node));
}

/** Checked input, or a refusal that puts the first message of every field next to it. */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  throw invalidInput(result.error);
}

function invalidInput(error: z.ZodError): AppError {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) errors[issue.path.join(".")] ??= issue.message;
  const { "": general, ...fields } = errors;
  const names = Object.keys(fields);
  return invalid(general ?? (names.length === 1 ? fields[names[0]!]! : "Check the marked fields."), fields);
}
