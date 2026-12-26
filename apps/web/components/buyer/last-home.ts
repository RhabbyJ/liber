/** The home this seller last compared buyers with, so the next buyer starts with it. The server reads it and checks whose it is. */
export const LAST_HOME = "liber-home";

export function rememberHome(id: string) {
  document.cookie = `${LAST_HOME}=${encodeURIComponent(id)}; Max-Age=${180 * 86_400}; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}
