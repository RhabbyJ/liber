import { redirect, unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { enterByReturnedCode, LINK_PAGE, ONE_LEFT_PAGE } from "../../../server/account/links";
import { refusal } from "../../../server/core/action";
import { flash } from "../../../server/core/flash";

/**
 * Where Supabase sends people back who used a link of its own mail templates. Only the browser that asked for the mail
 * can use the code, so a link sent by somebody else logs nobody in. Where to go next never comes out of the address.
 */
export async function GET({ nextUrl: { searchParams: search } }: NextRequest) {
  const [code, message, token, type] = ["code", "message", "token_hash", "type"].map((name) => search.get(name));
  if (token) redirect(`${LINK_PAGE}?${new URLSearchParams({ token_hash: token, type: type ?? "" })}`);
  // Its only message: one of two mailboxes has confirmed a new address.
  if (message && !code) redirect(ONE_LEFT_PAGE);
  let page: string | null = null;
  try {
    page = code ? await enterByReturnedCode(code) : null;
  } catch (error) {
    unstable_rethrow(error);
    // Nothing is wrong with the link: the account is suspended, say, or something is away.
    await flash((await refusal("account.returned-link", error)).message);
    page = "/login";
  }
  redirect(page ?? LINK_PAGE);
}
