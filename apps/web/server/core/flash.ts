import { cookies } from "next/headers";
import { FLASH_COOKIE } from "../../lib/flash";

/** Leaves one short message for the page somebody is sent to when they log in or out. It shows as a toast there. */
export async function flash(message: string) {
  (await cookies()).set(FLASH_COOKIE, message, { maxAge: 30, path: "/", sameSite: "lax" });
}
