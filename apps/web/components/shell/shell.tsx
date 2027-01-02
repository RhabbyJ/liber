import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { avatarColorIndex } from "../../lib/avatar-variant";
import { featureOn } from "../../server/features";
import { checkPrice } from "../../server/identity/price";
import { readActivity } from "../../server/notifications";
import { getSessionUser } from "../../server/session";
import { WayIn } from "../auth/way-in";
import { Toasts } from "../ui/toast";
import { AccountMenu } from "./account-menu";
import { Bell } from "./bell";
import { Wordmark } from "./brand";
import { LiveActivity } from "./live-activity";
import { ShellNav } from "./nav";
import { navItems } from "./nav-items";
import { NewTerms } from "./new-terms";
import { ScrollPlace } from "./scroll-place";
import { WhoseTab } from "./whose-tab";

/** The frame around every page: one bar on top, and on phones the links of signed-in people as tabs at the bottom. */
export async function Shell({ children }: { children: ReactNode }) {
  // While Supabase or the database is away nobody knows who is asking. The page says so; the frame claims nothing.
  const user = await getSessionUser().catch(() => "unknown" as const);
  const logo = <Wordmark />;
  const brand = <Link aria-label="LiberDoor, back to the map" className="brand" href="/">{logo}</Link>;
  const main = <><main className="shell-main" id="main-content">{children}</main><ScrollPlace /></>;
  const toasts = <Suspense><Toasts /></Suspense>;

  if (user === "unknown") {
    // A link would keep this frame, also when everything is back. This loads the site anew.
    // eslint-disable-next-line @next/next/no-html-link-for-pages
    const anew = <a aria-label="LiberDoor, back to the map" className="brand" href="/">{logo}</a>;
    return <div className="shell" data-guest=""><header className="shell-bar">{anew}</header>{main}{toasts}</div>;
  }

  if (!user) {
    return (
      <div className="shell" data-guest="">
        <header className="shell-bar">
          {brand}
          <nav aria-label="Main" className="shell-links">
            <Link className="shell-link" href="/how-it-works#sellers">For sellers</Link>
            <Link className="shell-link" href="/how-it-works#buyers">For buyers</Link>
            {checkPrice() ? <Link className="shell-link" href="/pricing">Pricing</Link> : null}
          </nav>
          <WayIn />
        </header>
        <WhoseTab person="" />
        {main}
        {toasts}
      </div>
    );
  }

  const messagingEnabled = featureOn("MESSAGING", user.id);
  const extras = navItems(user.roles, messagingEnabled, Boolean(user.adminStep)).filter((item) => item.phoneExtra);
  return (
    <div className="shell" data-user="">
      <header className="shell-bar">
        {brand}
        <ShellNav adminStep={Boolean(user.adminStep)} messagingEnabled={messagingEnabled} roles={user.roles} />
        <div className="shell-actions">
          <Bell />
          <AccountMenu
            email={user.email}
            items={[
              ...extras.map(({ href, icon, label }) => ({ href, icon, label, phoneOnly: true })),
              { href: "/account", icon: "settings", label: "Account" },
            ]}
            person={{ color: avatarColorIndex(user.avatarVariant, user.id), name: user.name?.trim() ?? "" }}
          />
        </div>
      </header>
      <WhoseTab person={user.id} />
      {main}
      <LiveActivity initial={readActivity(user).catch(() => null)} key={user.id} userId={user.id} />
      {user.hasOldTerms ? <NewTerms /> : null}
      {toasts}
    </div>
  );
}
