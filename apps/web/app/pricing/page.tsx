import { prisma } from "@liber/db";
import { INVITE_HOURS, PAID_PLANS, PLAN_DAYS, PLANS, type PaidPlan, type Plan } from "@liber/validators";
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
import { PLANS_PAGE } from "../../lib/plans-link";
import { safeInternalPath } from "../../lib/redirect";
import { hasRole, type SessionUser } from "../../server/authz";
import { reportError } from "../../server/core/report";
import { checkPrice } from "../../server/identity/price";
import { invitesLeft } from "../../server/invites/limits";
import { goToPlan } from "../../server/plans/actions";
import { askAgain, planOf, takePlan, type MyPlan } from "../../server/plans/plans";
import { getSessionUser } from "../../server/session";
import styles from "./pricing.module.css";

export const metadata: Metadata = {
  alternates: { canonical: PLANS_PAGE },
  description: "LiberDoor is free for buyers. Sellers start free and pay by the month when they want more homes and invites. Cancel anytime.",
  title: "Pricing",
};

const ORDER = ["FREE", ...PAID_PLANS] as const;

/** For guests, for a seller who has run out of room, and for one who comes back from Stripe. */
export default async function PricingPage({ searchParams }: PageProps<"/pricing">) {
  const price = checkPrice();
  if (!price) notFound();
  const { changed, next: from, paid } = await searchParams;
  const next = safeInternalPath(from, "");
  const user = await getSessionUser().catch(() => null);
  const selling = user && hasRole(user, "SELLER") ? user : null;
  const bought = selling && typeof paid === "string" && /^cs_\w{8,}(-\w+)*$/.test(paid) ? await arrived(() => takePlan(paid, selling.id)) : null;
  if (selling && changed) await arrived(() => askAgain(selling.id));
  const mine = selling && await planOf(prisma, selling.id);
  return (
    <Page description="Buyers never pay for a plan. Sellers pay by the month when they need more, and cancel anytime." title="Free to start" width="wide">
      <div className="stack loose">
        {bought === "waiting" ? <Alert tone="wait">Your payment is on its way. Your plan starts as soon as it arrives, and we&apos;ll tell you.</Alert> : null}
        {bought && bought !== "waiting" ? <Alert action={<Onward to={next || "/seller/properties"} />} title={`Your ${PLANS[bought.plan].name} plan is ready.`}>It renews on {date(bought.until!)}. You can change or cancel it here.</Alert> : null}
        {mine?.isUnpaid ? <Alert title="Your last payment failed." tone="bad">Update your card by {date(mine.until!)} to keep {PLANS[mine.plan].name}.</Alert> : null}
        {changed && next && mine?.until && !mine.isUnpaid ? <Alert action={<Onward to={next} />}>You have {PLANS[mine.plan].name}.</Alert> : null}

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
            <Question ask="How do I change or cancel my plan?">Press &quot;Manage plan&quot; on this page. If you cancel, you keep the plan until the end of the month you paid for. If you change it, the days you paid for already are taken off the new price.</Question>
            <Question ask="What happens when a plan ends?">Your homes, invites and chats stay as they are. You only need a plan again to add more than Free has room for.</Question>
            <Question ask="Which invites count?">The ones you sent in the last {PLAN_DAYS} days. If a buyer doesn&apos;t answer within {INVITE_HOURS} hours, that invite doesn&apos;t count.</Question>
            <Question ask="Can I pay to be shown first?">No. A plan only gives you more room. Badges, the order of buyers and what you see of them are the same for everybody.</Question>
            <Question ask="Do you take a commission?">No. LiberDoor takes nothing from the sale of a home.</Question>
          </div>
        </section>
      </div>
    </Page>
  );
}

/** Stripe's message can still be on its way, so the page asks for itself. */
async function arrived<T>(ask: () => Promise<T>) {
  try {
    return await ask();
  } catch (error) {
    await reportError("A plan could not be read at Stripe when somebody came back from there.", error);
    return "waiting" as const;
  }
}

/** A whole new page: with a Link the invite would open over this one. */
const Onward = ({ to }: { to: string }) => <a className="button sm" href={to}>Continue</a>;

async function Used({ seller }: { seller: SessionUser }) {
  const [homes, { days, left, most }] = await Promise.all([prisma.sellerProperty.count({ where: { archivedAt: null, ownerUserId: seller.id } }), invitesLeft(seller.id)]);
  return <p className="soft">You have {countOf(homes, "home")} and {left} of {countOf(most, "invite")} left{days === 1 ? " today" : ""}.</p>;
}

function PlanCard({ check, mine, next, plan, user }: { check: string; mine: MyPlan | null; next: string; plan: Plan; user: SessionUser | null }) {
  const { homes, invites, name, price } = PLANS[plan];
  // One main button: the next plan up from theirs, or what keeps the one they have.
  const at = ORDER.indexOf(mine?.plan ?? "FREE");
  const keeps = mine?.until && (mine.isUnpaid || !mine.renews);
  const look = (isMain: boolean) => `button lg block${isMain ? "" : " secondary"}`;
  const isNext = !keeps && ORDER.indexOf(plan) === at + 1;
  const goTo = (label: string, isMain: boolean, to?: PaidPlan) => (
    <ActionForm action={goToPlan} fields={{ ...(to ? { plan: to } : {}), ...(next ? { next } : {}) }}><SubmitButton className={look(isMain)}>{label}</SubmitButton></ActionForm>
  );
  return (
    <li className={styles.plan} data-mine={mine?.plan === plan ? "" : undefined}>
      <div>
        <h3>{name}</h3>
        <p className={styles.price}><strong>{money(price)}</strong>{plan === "FREE" ? null : <> <span>a month</span></>}</p>
      </div>
      <Points points={[countOf(homes, "home"), `${invites} invites every ${PLAN_DAYS} days`, plan === "FREE" ? `ID check, ${check} once` : "ID check included"]} />
      <div className={styles.way}>
        {plan === "FREE" || mine?.until ? null : <p className="meta">Renews every month until you cancel.</p>}
        {!user ? <PanelLink className={look(isNext)} href={withNext("/signup?role=seller", plan === "FREE" ? "" : PLANS_PAGE)}>{plan === "FREE" ? "Start free" : `Get ${name}`}</PanelLink>
          : mine?.plan === plan ? (
            <>
              <p className="meta">{!mine.until ? "Your plan now" : mine.isUnpaid ? `Kept until ${date(mine.until)}` : `${mine.renews ? "Renews" : "Ends"} on ${date(mine.until)}`}</p>
              {mine.until ? goTo(mine.isUnpaid ? "Update card" : mine.renews ? "Manage plan" : `Keep ${name}`, Boolean(keeps)) : null}
            </>
          ) : mine && plan !== "FREE" && !keeps ? goTo(mine.until ? `Change to ${name}` : `Get ${name}`, isNext, plan) : null}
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
