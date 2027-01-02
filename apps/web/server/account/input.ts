import { CODE_LENGTH, cleanEmail, codeFrom, LOGIN_CODE_LENGTH, passwordProblem, SIGNUP_ROLES } from "@liber/validators/src/account";
import { z } from "zod";
import { ASK_LAST_NAME, isOneWord, normalizeSignupName } from "../../lib/public-identity";
import { safeInternalPath } from "../../lib/redirect";

export const email = z.string({ error: "Enter your email address." }).transform((value, context) => {
  const clean = cleanEmail(value);
  if (clean) return clean;
  context.addIssue({ code: "custom", message: value.trim() ? "That doesn't look like an email address." : "Enter your email address." });
  return z.NEVER;
});

/** Spaces at the ends come from copying, never from choosing. They go everywhere, so a password always fits itself. */
export const password = z.string({ error: "Enter your password." }).trim().min(1, "Enter your password.").max(1024, "That's too long for a password.");

export const newPassword = z.string({ error: passwordProblem("")! }).trim().superRefine((value, context) => {
  const problem = passwordProblem(value);
  if (problem) context.addIssue({ code: "custom", message: problem });
});

export const fullName = z.string({ error: "Enter your name." }).transform((value, context) => {
  const name = normalizeSignupName(value);
  if (name) return name;
  context.addIssue({
    code: "custom",
    message: !value.trim() ? "Enter your name."
      : value.trim().length > 160 ? "Keep your name to 160 characters." : "A name can only have letters, hyphens, apostrophes and periods.",
  });
  return z.NEVER;
});

export const role = z.enum(SIGNUP_ROLES, { error: "Choose one, so we know where to start." });

export const code = z.string({ error: "Enter the code." }).transform((value) => codeFrom(value))
  .refine((digits) => digits.length === CODE_LENGTH, `Enter all ${CODE_LENGTH} digits.`);

/** From the app on an admin's phone. */
export const loginCode = z.string({ error: "Enter the code." }).transform((value) => codeFrom(value, LOGIN_CODE_LENGTH))
  .refine((digits) => digits.length === LOGIN_CODE_LENGTH, `Enter all ${LOGIN_CODE_LENGTH} digits.`);

/** A page of ours, or nothing. */
export const next = z.string().optional().transform((value) => safeInternalPath(value) || undefined);

/**
 * A single word is asked about once (`askedName`): the ID check later compares the name with the one on the ID. It is said
 * together with what else is missing, or they would correct the form twice.
 */
export const signUp = z.object({ askedName: z.string().optional(), email, name: fullName, next, password: newPassword, role }).refine(
  ({ askedName, name }) => askedName === "yes" || typeof name !== "string" || !isOneWord(name),
  { error: ASK_LAST_NAME, path: ["name"], when: () => true },
);
