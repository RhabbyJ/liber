// What an account is made of: address, password, code. Plain functions without zod, because the sign-in pages use
// them while people type and have to stay light.

export const SIGNUP_ROLES = ["buyer", "seller", "both"] as const;
export type SignupRole = (typeof SIGNUP_ROLES)[number];

export const PASSWORD_MIN = 12;
/** The hash reads no further than this many bytes, so a longer password would only look safer. */
const PASSWORD_MAX_BYTES = 72;

/** An address the way it is stored and compared, or null when it can't be one. */
export function cleanEmail(value: string) {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@,;<>()"\\]+@(?:[^\s@.,;<>()"\\]+\.)+[^\s@.,;<>()"\\]{2,}$/.test(email) ? email : null;
}

/** What is missing before this can be a new password, or null when it is fine. */
export function passwordProblem(password: string) {
  if ([...password].length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  // Not a number: 72 bytes are 24 letters in Korean.
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return "That's too long. Use fewer characters.";
  return null;
}

/** Eight, because Supabase itself takes guesses, too, from people who go past this site and its limits. */
export const CODE_LENGTH = 8;
/** What every authenticator app shows. */
export const LOGIN_CODE_LENGTH = 6;

/** The digits of a code, also out of "Your code is 1234 5678" or a whole pasted mail. */
export function codeFrom(text: string, length = CODE_LENGTH) {
  const plain = text.normalize("NFKC");
  const [whole] = plain.match(/(?<!\d)\d{4}[\s-]?\d{4}(?!\d)/) ?? [];
  return (whole ?? plain).replace(/\D/g, "").slice(0, length);
}

const MAIL_DOMAINS = [
  "gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "aol.com", "msn.com", "live.com", "comcast.net", "att.net",
  "sbcglobal.net", "verizon.net", "protonmail.com",
];
/** One letter away from a well-known one, and real. */
const LOOKALIKES = ["mail.com", "ymail.com"];

/** "maya@gmail.com" for "maya@gmial.com": a slip in a well-known address, or null. Only ever a question, never a correction. */
export function likelyEmail(value: string) {
  const email = cleanEmail(value);
  if (!email) return null;
  const at = email.lastIndexOf("@");
  const domain = email.slice(at + 1);
  if (MAIL_DOMAINS.includes(domain) || LOOKALIKES.includes(domain)) return null;
  const meant = MAIL_DOMAINS.find((known) => isOneSlipFrom(known, domain));
  return meant ? `${email.slice(0, at)}@${meant}` : null;
}

/** One letter too many, missing, wrong, or two swapped. */
function isOneSlipFrom(known: string, typed: string) {
  let start = 0;
  while (start < known.length && known[start] === typed[start]) start += 1;
  let end = 0;
  while (end < Math.min(known.length, typed.length) - start && known.at(-1 - end) === typed.at(-1 - end)) end += 1;
  const [missing, extra] = [known.slice(start, known.length - end), typed.slice(start, typed.length - end)];
  return missing.length + extra.length === 1
    || (missing.length === 1 && extra.length === 1)
    || (missing.length === 2 && extra === `${missing[1]}${missing[0]}`);
}
