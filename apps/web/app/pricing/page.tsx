import { prisma } from "@liber/db";
import { INVITE_HOURS, PAID_PLANS, PLAN_DAYS, PLANS, type Plan } from "@liber/validators";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Icon } from "../../components/icon";
import { Alert } from "../../components/ui/feedback";
import { ActionForm, SubmitButton } from "../../components/ui/form";
import { Page } from "../../components/ui/page";
import { PanelLink } from "../../components/ui/panel-link";
import { countOf, date, money } from "../../lib/format";
import { withNext } from "../../lib/login-link";
import { safeInternalPath } from "../../lib/redirect";
import { hasRole, type SessionUser } from "../../server/authz";
import { reportError } from "../../server/core/report";
import { checkPrice } from "../../server/identity/price";
import { invitesLeft } from "../../server/invites/limits";
import { choosePlan } from "../../server/plans/actions";
import { planOf, PLANS_PAGE, takePass } from "../../server/plans/passes";
import { getSessionUser } from "../../server/session";
import styles from "./pricing.module.css";

export const metadata: Metadata = {
  alternates: { canonical: PLANS_PAGE },
  description: "LiberDoor is free for buyers. Sellers start free and pay once, without a subscription, when they want more homes and invites.",
  title: "Pricing",
};

type Mine = Awaited<ReturnType<typeof planOf>>;
const ORDER = ["FREE", ...PAID_PLANS] as const;

/** For guests, for a seller who has run out of room, and for one who comes back from paying. */
export default async function PricingPage({ searchParams }: PageProps<"/pricing">) {
  const price = checkPrice();
  if (!price) notFound();
  const { next: from, paid } = await searchParams;
  const next = safeInternalPath(from, "");
  const user = await getSessionUser().catch(() => null);
  const bought = user && typeof paid === "string" && /^cs_\w{8,}(-\w+)*$/.test(paid) ? await arrived(paid, user.id) : null;
  const selling = user && hasRole(user, "SELLER") ? user : null;
  const mine = selling && await planOf(prisma, selling.id);
  return (
    <Page description="Buyers never pay for a plan. Sellers pay once when they need more, and nothing renews by itself." title="Free to start" width="wide">
      <div className="stack loose">
        {bought === "waiting" ? <Alert tone="wait">Your payment is on its way. Your pass starts as soon as it arrives, and we&apos;ll tell you.</Alert> : null}
        {bought && bought !== "waiting" ? (
          // A whole new page: with a Link the invite would open over this one.
          <Alert action={<a className="button sm" href={next || "/seller/properties"}>Continue</a>} title={`Your ${PLANS[bought.plan].name} pass is ready.`}>It counts until {date(bought.until)}.</Alert>
        ) : null}

        <section aria-labelledby="sellers-title">
          <div className={styles.head}>
            <h2 id="sellers-title">For sellers</h2>
            {selling ? <Used seller={selling} /> : null}
          </div>
          <ul className={styles.plans}>
            {ORDER.map((plan) => <PlanCard check={price} key={plan} mine={mine} next={next} plan={plan} user={user} />)}
          </ul>
        </section>

        <section aria-labelledby="buyers-title">
          <h2 className={styles.head} id="buyers-title">For buyers</h2>
          <div className={`card ${styles.buyers}`}>
            <div><p className={styles.price}><strong>Free</strong></p><p className="soft">Your profile, every invite and every chat.</p></div>
            <Points points={["Only verified sellers see your whole profile", "Badges for a pre-approval or proof of funds", `ID check, ${price} once`]} />
            {user ? null : <PanelLink className="button secondary lg" href="/signup?role=buyer">Create your profile</PanelLink>}
          </div>
        </section>

        <section aria-labelledby="questions-title">
          <h2 className={styles.head} id="questions-title">Good to know</h2>
          <div className={`rows ${styles.questions}`}>
            <Question ask={`Why does the ID check cost ${price}?`}>Stripe compares a photo ID with a selfie, so buyers and sellers know the other one is real. You pay it once, and it comes with Plus and Pro. After a year buyers can renew it to keep their badge.</Question>
            <Question ask="What happens when a pass ends?">Your homes, invites and chats stay as they are. You only need a pass again to add more than Free has room for.</Question>
            <Question ask="Which invites count?">The ones you sent in the last {PLAN_DAYS} days. If a buyer doesn&apos;t answer within {INVITE_HOURS} hours, that invite doesn&apos;t count.</Question>
            <Question ask="Can I pay to be shown first?">No. A pass only gives you more room. Badges, the order of buyers and what you see of them are the same for everybody.</Question>
            <Question ask="Do you take a commission?">No. LiberDoor takes nothing from the sale of a home.</Question>
          </div>
        </section>
      </div>
    </Page>
  );
}

/** Stripe's message can still be on its way, so the page asks for itself. */
async function arrived(sessionId: string, userId: string) {
  try {
    return await takePass(sessionId, userId);
  } catch (error) {
    await reportError("A pass that somebody came back with could not be read at Stripe.", error);
    return "waiting" as const;
  }
}

async function Used({ seller }: { seller: SessionUser }) {
  const [homes, { days, left, most }] = await Promise.all([prisma.sellerProperty.count({ where: { archivedAt: null, ownerUserId: seller.id } }), invitesLeft(seller.id)]);
  return <p className="soft">You have {countOf(homes, "home")} and {left} of {countOf(most, "invite")} left{days === 1 ? " today" : ""}.</p>;
}

function PlanCard({ check, mine, next, plan, user }: { check: string; mine: Mine | null; next: string; plan: Plan; user: SessionUser | null }) {
  const { homes, invites, months, name, price } = PLANS[plan];
  const isMine = mine?.plan === plan;
  const isBelow = mine !== null && ORDER.indexOf(plan) < ORDER.indexOf(mine.plan);
  // One main button: the next plan up from theirs.
  const look = `button lg block${ORDER.indexOf(plan) === ORDER.indexOf(mine?.plan ?? "FREE") + 1 ? "" : " secondary"}`;
  return (
    <li className={styles.plan} data-mine={isMine ? "" : undefined}>
      <div>
        <h3>{name}</h3>
        <p className={styles.price}><strong>{money(price)}</strong>{months ? <> <span>once, for {months} months</span></> : null}</p>
      </div>
      <Points points={[countOf(homes, "home"), `${invites} invites every ${PLAN_DAYS} days`, months ? "ID check included" : `ID check, ${check} once`]} />
      <div className={styles.way}>
        {isMine ? <p className="meta">{mine.until ? `Yours until ${date(mine.until)}` : "Your plan now"}</p> : null}
        {!user ? <PanelLink className={look} href={withNext("/signup?role=seller", months ? PLANS_PAGE : "")}>{months ? `Get ${name}` : "Start free"}</PanelLink>
          : mine && months && !isBelow ? (
            <ActionForm action={choosePlan} fields={{ plan, ...(next ? { next } : {}) }}>
              <SubmitButton className={look}>{isMine ? `Add ${months} months` : `Get ${name}`}</SubmitButton>
            </ActionForm>
          ) : null}
      </div>
    </li>
  );
}

const Points = ({ points }: { points: string[] }) => (
  <ul className={styles.points}>{points.map((point) => <li key={point}><Icon name="check" size={20} />{point}</li>)}</ul>
);

const Question = ({ ask, children }: { ask: string; children: ReactNode }) => (
  <details><summary>{ask}<Icon name="chevron-down" size={20} /></summary><p>{children}</p></details>
);
