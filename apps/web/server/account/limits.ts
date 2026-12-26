import { prisma } from "@liber/db";
import { AppError, waitText } from "../core/errors";
import { count, giveBack, type Limit } from "../core/limit";
import { reportError } from "../core/report";

type Rule = [rule: Limit, who: string];

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Between two mails to the same address. The page counts it down. */
const MAIL_PAUSE_SECONDS = 60;
export const mailPauseLeft = (sent: number) => Math.max(0, Math.ceil(MAIL_PAUSE_SECONDS - (Date.now() - sent) / 1_000));
/**
 * Mails with a code to one address, whoever asks for them, so nobody can fill somebody's mailbox. Counted for each kind: a
 * stranger who signs up with somebody's address must not use up the codes its owner needs for a new password.
 */
const MAILS: Limit = { max: 6, name: "account-mails", per: HOUR };

/**
 * Tries to log in, right or wrong, all counted before the password is looked at, so guesses sent at once count too.
 * What stops guessing is counted per visitor and address together: somebody else's wrong tries never keep the owner
 * out. Only the last rule counts an address from everywhere; it spares browsers the owner has used before, and
 * whoever meets it can still get in through "Forgot password?". It counts what the others let through, or one visitor
 * alone could use it up.
 */
export async function beforeLogin({ address, email, known }: { address: string; email: string; known: boolean }) {
  const refusal = (wait: string) => `Too many tries. Wait ${wait}, or set a new password.`;
  await spend([
    [{ max: 5, name: "login-minute", per: MINUTE }, `${address} ${email}`],
    [{ max: 20, name: "login-hour", per: HOUR }, `${address} ${email}`],
    [{ max: 40, name: "login-visitor", per: 10 * MINUTE }, address],
    [{ max: 300, name: "login-visitor-day", per: DAY }, address],
  ], refusal);
  if (!known) await spend([[{ max: 50, name: "login-address", per: HOUR }, email]], refusal);
}

/** Every sign-up sends a mail. */
export const beforeSignUp = ({ address, email }: { address: string; email: string }) => spend([
  [{ max: 20, name: "signup-visitor", per: HOUR }, address],
  [MAILS, `signup ${email}`],
], (wait) => `That's a lot of sign-ups. Try again in ${wait}.`);
/** After a sign-up whose password Supabase did not take: no mail went out. */
export const noMailSent = (email: string) => giveBack(MAILS, `signup ${email}`);

/** A link can be guessed as well: its token is made from the address and the code in the same mail. */
export const beforeLink = ({ address }: { address: string }) => spend(
  [[{ max: 60, name: "link-visitor", per: HOUR }, address]], (wait) => `Wait ${wait}, or type the code from the email.`,
);

/** A code can be guessed, so the tries are few. The link in the same mail works whatever this says. */
export const beforeCode = ({ address, email }: { address: string; email: string }) => spend([
  [{ max: 10, name: "code-hour", per: HOUR }, email],
  [{ max: 30, name: "code-day", per: DAY }, email],
  [{ max: 60, name: "code-visitor", per: HOUR }, address],
], (wait) => `Too many codes. Wait ${wait}, or use the link in the email.`);

/**
 * Another mail with a code. Null when it may go out. Asked again within a minute, in another tab or by a form that was
 * sent twice, it says when the last one did: that one is still on its way. The same for every address, account or not.
 */
export async function beforeMail({ address, email, kind }: { address: string; email: string; kind: string }) {
  await spend([[MAILS, `${kind} ${email}`], [{ max: 30, name: "mail-visitor", per: HOUR }, address]],
    (wait) => `That's a lot of codes. Ask again in ${wait}, or use the link in the newest email.`);
  const { allowed, retryAfter } = await count({ max: 1, name: "mail-pause", per: MAIL_PAUSE_SECONDS }, `${kind} ${email}`);
  return allowed ? null : Date.now() - (MAIL_PAUSE_SECONDS - retryAfter) * 1_000;
}

/**
 * Supabase sends so many mails an hour, and then none. It says so to a new address and not to one that has an account, so
 * whoever hears it first makes it known, and for a while everybody hears the same.
 */
const NO_MAIL: Limit = { max: 1, name: "no-mail", per: 5 * MINUTE };
export async function noMailLeft(cause: unknown) {
  await count(NO_MAIL, "everybody");
  await reportError("Supabase Auth sends no more mail this hour.", cause);
  return noMail(NO_MAIL.per);
}
export async function requireMail() {
  const [row] = await prisma.$queryRaw<{ left: number }[]>`
    SELECT ceil(extract(epoch FROM expires_at - clock_timestamp()))::integer AS left FROM app_private.rate_limit_buckets WHERE namespace = ${NO_MAIL.name} AND expires_at > clock_timestamp()`;
  if (row) throw noMail(row.left);
}
const noMail = (retryAfter: number) => new AppError("RATE_LIMITED", `We can't send more email right now. Try again in ${waitText(retryAfter)}.`, { retryAfter });

/** Counts one use of every rule, and refuses with the longest wait when one of them is used up. */
async function spend(rules: Rule[], message: (wait: string) => string) {
  const answers = await Promise.all(rules.map(([rule, who]) => count(rule, who)));
  const retryAfter = Math.max(0, ...answers.filter(({ allowed }) => !allowed).map((answer) => Math.max(1, answer.retryAfter)));
  if (retryAfter) throw new AppError("RATE_LIMITED", message(waitText(retryAfter)), { retryAfter });
}

/**
 * Waits until at least this long has passed since `start`. How fast a refusal comes would otherwise tell whether an
 * address has an account.
 */
export async function evenly(start: number, milliseconds: number) {
  const left = milliseconds - (performance.now() - start);
  if (left > 0) await new Promise((resolve) => setTimeout(resolve, left));
}
