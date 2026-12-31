import { INVITE_HOURS } from "@liber/validators/src/invite-text";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { AtAnchor } from "../../components/guest/at-anchor";
import { Page } from "../../components/ui/page";
import { PanelLink } from "../../components/ui/panel-link";
import { Words } from "../../components/ui/words";
import { supportEmail } from "../../server/account/support";
import { checkPrice } from "../../server/identity/price";
import { hasRole, type AppRole, type SessionUser } from "../../server/authz";
import styles from "./how-it-works.module.css";

type Step = [what: string, how: ReactNode];

/** Where the ID check comes in, while there is one. */
const CHECK = "CHECK";
const buying: (Step | typeof CHECK)[] = [
  ["Say what you want", "Your area, budget and must-haves."],
  ["Stay private", "Sellers see only your first name and last initial until you share more."],
  ["Show you're ready", "If you like, we check your pre-approval or proof of funds. Sellers see a badge, never the papers."],
  CHECK,
  ["Answer invites", "See the photos, price and address. Ask a question, plan a tour or say no."],
  ["Agree on terms", "Write a letter of intent with your price and dates. You go back and forth until it fits both of you."],
  ["Buy it outside LiberDoor", "An attorney or an agent prepares the contract, and an escrow company holds the money. We show you what usually comes next."],
];

const selling: (Step | typeof CHECK)[] = [
  ["See who's looking", <>Every buyer has an area, a budget and a wish list. <Link className="link" href="/">Look around the map</Link> before you sign up. We check every seller before they see whole profiles.</>],
  ["Add your home", "Photos, price and facts. Nobody sees it until you invite them."],
  CHECK,
  ["Show it's yours", "We compare your ID with county records, or look at a tax bill or deed. Buyers never see either."],
  ["Invite buyers who fit", `They have ${INVITE_HOURS} hours to ask a question, plan a tour or say no.`],
  ["Agree on terms", "A buyer sends you a letter of intent. Agree to it, or answer with your own terms."],
  ["Sell it outside LiberDoor", "An attorney or an agent prepares the contract, and an escrow company holds the money. Say when the sale has closed, and we put the home away for you."],
];

const limits = [
  ["Not a listing site", "Homes here are private. Only the buyers you invite see yours."],
  ["Not your agent", "We bring you together. We don't advise or negotiate for you."],
  ["Not a bank or escrow", "No money for a home moves through LiberDoor, and an invite isn't an offer."],
];

const withCheck = (steps: (Step | typeof CHECK)[], price: string | null, when: string) => steps.flatMap((step): Step[] => (
  step !== CHECK ? [step] : price ? [["Verify your ID", `Once, for ${price}, ${when}. You'll meet at somebody's home, so both sides show who they are.`]] : []));

type Way = [words: string, href: string];

/**
 * The whole page. Only the two buttons depend on who is asking, so while that is not known (`user` left out) everything
 * else stands already.
 */
export function Guide({ user }: { user?: SessionUser | null }) {
  const support = supportEmail();
  const price = checkPrice();
  /** Nothing for somebody who is here for the other side. */
  const button = (role: AppRole, forGuests: Way, forThem: Way) => {
    if (user === undefined) return <span aria-hidden="true" className={`skeleton ${styles.unknown}`} />;
    const [words, href] = user ? forThem : forGuests;
    return user && !hasRole(user, role) ? null : <PanelLink className="button lg" href={href}>{words}</PanelLink>;
  };
  return (
    <Page width="wide">
      <div className={styles.story}>
        <header className={styles.hero}>
          <div>
            <h1><span>Buyers say what they want.</span> <span>Sellers invite them.</span></h1>
            <p>LiberDoor is a private directory of home buyers in Los&nbsp;Angeles&nbsp;County.</p>
            <div className={styles.ways}>
              <a className="button secondary lg" href="#buyers">I&apos;m buying</a>
              <a className="button secondary lg" href="#sellers">I&apos;m selling</a>
            </div>
          </div>
          <div className={styles.photo}>
            <Image alt="A white Spanish home with red bougainvillea" fetchPriority="high" fill loading="eager" sizes="(max-width: 767px) 100vw, 55vw" src="/images/homes/house-5.webp" />
          </div>
        </header>

        <Side
          action={button("BUYER", ["Create your profile", "/signup?role=buyer"], ["Open your profile", "/buyer/profile"])}
          id="buyers"
          photo={{ alt: "A green craftsman home under an old tree", src: "/images/homes/house-2.webp" }}
          side="left"
          steps={withCheck(buying, price, "before sellers can find you")}
          title="Buying? Let&nbsp;sellers&nbsp;find&nbsp;you."
        />
        <Side
          action={button("SELLER", ["Add your home", "/signup?role=seller"], ["Add your home", "/seller/properties/new"])}
          id="sellers"
          photo={{ alt: "A white farmhouse in front of dry hills", src: "/images/homes/house-6.webp" }}
          side="right"
          steps={withCheck(selling, price, "before you see whole profiles and invite")}
          title="Selling? Show your home only to buyers you choose."
        />

        <section aria-labelledby="limits-title" className={styles.limits}>
          <h2 id="limits-title">What LiberDoor isn&apos;t</h2>
          <ul>{limits.map(([title, text]) => <li key={title}><h3>{title}</h3><p>{text}</p></li>)}</ul>
        </section>

        {support ? (
          <section aria-labelledby="help-title" className={styles.help} id="help">
            <h2 id="help-title">Questions?</h2>
            <p><Words text={`Write to ${support}.`} /></p>
          </section>
        ) : null}
      </div>
      <AtAnchor />
    </Page>
  );
}

/** One side of LiberDoor, from the first step to the last, beside a photo. */
function Side({ action, id, photo, side, steps, title }: {
  action: ReactNode;
  id: string;
  photo: { alt: string; src: string };
  side: "left" | "right";
  steps: Step[];
  title: string;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className={styles.way} data-photo={side} id={id}>
      {/* The bar links straight to these, so their photos are often the first thing on the screen. They are cut to the
          height of the words, which takes a wider picture than one sees. */}
      <div className={styles.photo}><Image alt={photo.alt} fill loading="eager" sizes="(max-width: 767px) 100vw, 900px" src={photo.src} /></div>
      <div className={styles.words}>
        <h2 id={`${id}-title`}>{title}</h2>
        <ol className={styles.steps}>{steps.map(([what, how]) => <li key={what}><h3>{what}</h3><p>{how}</p></li>)}</ol>
        {action}
      </div>
    </section>
  );
}
