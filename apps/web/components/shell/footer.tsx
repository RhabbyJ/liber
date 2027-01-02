import Link from "next/link";
import { dayKey } from "../../lib/format";
import { supportEmail } from "../../server/account/support";
import { checkPrice } from "../../server/identity/price";
import { getSessionUser } from "../../server/session";

/** Not "Log in": the one in the bar on top knows where to lead back to. */
const guestLinks = [
  { href: "/", label: "Map" },
  { href: "/how-it-works#buyers", label: "For buyers" },
  { href: "/how-it-works#sellers", label: "For sellers" },
];
const forAll = [
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
];

/** At the end of every page made with <Page>. Signed-in people have the navigation for the rest. */
export async function SiteFooter() {
  // It says nothing that depends on who is asking, so it does not break when nobody can tell.
  const user = await getSessionUser().catch(() => null);
  const support = supportEmail();
  const links = [...user ? [] : guestLinks, ...checkPrice() ? [{ href: "/pricing", label: "Pricing" }] : [], ...forAll];
  return (
    <footer className="footer">
      <nav aria-label="Footer" className="footer-links">
        {links.map((link) => <Link href={link.href} key={link.label}>{link.label}</Link>)}
        {support ? <a href={`mailto:${support}`}>Contact</a> : null}
      </nav>
      <p>
        LiberDoor is a private directory of home buyers. Properties stay private and people decide every step themselves.
        LiberDoor is not an escrow, lender or transaction execution service. Invites are not offers, escrow instructions,
        funds custody or automated transactions.
      </p>
      <p>Equal housing opportunity. <Link className="link" href="/terms">Our terms</Link> say that nobody is turned down because of who they are.</p>
      <p>© {dayKey(new Date()).slice(0, 4)} LiberDoor</p>
    </footer>
  );
}
