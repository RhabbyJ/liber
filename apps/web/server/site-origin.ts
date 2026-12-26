/** The address this site calls its own in mails, shared links and robots.txt. Null when it is missing or not a plain https address. */
export function configuredSiteOrigin() {
  const production = process.env.NODE_ENV === "production";
  const configured = process.env.SITE_URL || (production ? null : process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000");
  if (!configured || !URL.canParse(configured)) return null;
  const { hash, hostname, origin, password, pathname, protocol, search, username } = new URL(configured);
  // Also in a production build on somebody's own computer (npm run dev -- --built), never where the site is hosted.
  const ownComputer = !process.env.VERCEL && protocol === "http:" && ["127.0.0.1", "localhost"].includes(hostname);
  if ((protocol !== "https:" && !ownComputer) || username || password || pathname !== "/" || search || hash) return null;
  return origin;
}
