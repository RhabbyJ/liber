/** One message that survives a redirect: the server leaves it, and the next page shows it as a toast. */
export const FLASH_COOKIE = "liber-flash";

/** The message in `document.cookie`. Null when there is none, or when nobody can read it. */
export function readFlash(cookies: string) {
  const text = cookies.split("; ").find((cookie) => cookie.startsWith(`${FLASH_COOKIE}=`))?.slice(FLASH_COOKIE.length + 1);
  try {
    return text ? decodeURIComponent(text).slice(0, 200) : null;
  } catch {
    return null;
  }
}
