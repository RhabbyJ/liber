import { prisma } from "@liber/db";
import { AppError, conflict, invalid, waitText } from "../core/errors";
import { limit } from "../core/limit";
import { refusedCode } from "./codes";
import { browserAuth, linkTarget, passingAuth, refused } from "./door";
import { beforeCode, mailPauseLeft } from "./limits";
import { requirePassword } from "./passwords";

/** A change of address that waits for codes. Each mailbox has its own; `open` are those that still need one. */
export type NewAddress = { email: string; open: ("new" | "old")[]; sent: number };

/** An hour after the mails went out nothing waits any more, and the old address simply stays. */
export async function newAddressOf(userId: string): Promise<NewAddress | null> {
  const [row] = await prisma.$queryRaw<{ email: string; isNewOpen: boolean; isOldOpen: boolean; sent: Date }[]>`
    SELECT email_change AS email, email_change_sent_at AS sent, email_change_token_new <> '' AS "isNewOpen", email_change_token_current <> '' AS "isOldOpen"
    FROM auth.users WHERE id = ${userId}::uuid AND email_change <> '' AND email_change_sent_at > now() - interval '1 hour'`;
  if (!row) return null;
  return { email: row.email, open: [...(row.isOldOpen ? ["old" as const] : []), ...(row.isNewOpen ? ["new" as const] : [])], sent: row.sent.getTime() };
}

type Me = { email: string; id: string };
const tookTooLong = () => new AppError("NOT_WAITING", "This took too long. Start again with the new email.");
const cannotBeUsed = () => invalid("This address can't be used.", { email: "This address can't be used. It may have its own LiberDoor account." });

/**
 * Asks to move the account to another address. Both mailboxes get a code, so neither an open laptop nor somebody with
 * the old password can take the account away.
 */
export async function askForAddress(me: Me, { email, password }: { email: string; password: string }, { address }: { address: string }) {
  if (email === me.email) throw invalid("That's your address already.", { email: "That's your address already." });
  const change = await newAddressOf(me.id);
  const left = change ? mailPauseLeft(change.sent) : 0;
  if (left) {
    // The same form again, because our answer got lost on its way: the codes are out.
    if (change!.email === email) return;
    throw new AppError("RATE_LIMITED", `We just sent codes for ${change!.email}. You can ask again in ${waitText(left)}.`, { retryAfter: left });
  }
  await requirePassword({ email: me.email, password }, { address });
  // Few enough that nobody can go through a list to see who has an account.
  await limit({ max: 5, name: "new-address", per: 24 * 60 * 60 }, me.id);
  await sendAddressCodes(email);
}

/** New codes for the same address, except when the last ones are still on their way. */
export async function sendAddressCodesAgain(me: Me) {
  const change = await newAddressOf(me.id);
  if (!change) throw tookTooLong();
  if (mailPauseLeft(change.sent)) return;
  await limit({ max: 10, name: "new-address-mails", per: 24 * 60 * 60 }, me.id);
  await sendAddressCodes(change.email);
}

async function sendAddressCodes(email: string) {
  const { error } = await (await browserAuth()).updateUser({ email }, { emailRedirectTo: linkTarget() });
  if (!error) return;
  if (error.code === "email_exists") throw cannotBeUsed();
  if (error.code === "insufficient_aal") throw conflict("Open the admin pages and enter your login code first. Then change your email.");
  const refusal = await refused(error, { doing: "change an address", email });
  throw refusal.code === "NEEDS_CHECK" ? cannotBeUsed() : refusal;
}

/** One of the two codes. Returns what is left to do, null when the account has its new address. */
export async function checkAddressCode(me: Me, { code, which }: { code: string; which: "new" | "old" }, { address }: { address: string }) {
  const change = await newAddressOf(me.id);
  if (!change) throw tookTooLong();
  const email = which === "new" ? change.email : me.email;
  await beforeCode({ address, email });
  // Not in this browser's name: the person is logged in already and stays so.
  const auth = await passingAuth();
  const { data, error } = await auth.verifyOtp({ email, token: code, type: "email_change" });
  if (error) {
    const refusal = await refusedCode(error, { email, isTheirs: false });
    throw refusal.errors ? invalid(refusal.message, { [which]: refusal.errors.code! }) : refusal;
  }
  if (data.session) await auth.signOut({ scope: "local" });
  return newAddressOf(me.id);
}
