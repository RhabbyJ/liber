import Link from "next/link";
import type { ReactNode } from "react";
import { date, money } from "../../lib/format";
import { PLAN_DAYS, PLANS } from "@liber/validators";
import { goToCheck, takeName, tryAnotherId } from "../../server/identity/actions";
import type { Check } from "../../server/identity/check";
import { writeToUs } from "../../server/account/support";
import { ChangeName } from "../account/name-setting";
import { PlansLink } from "../plans/plans-link";
import { PublishAgain } from "../profile/findable";
import { Icon } from "../icon";
import { Alert, Status } from "../ui/feedback";
import { ActionForm, SubmitButton } from "../ui/form";
import { Words } from "../ui/words";
import styles from "./state.module.css";
import { problemText } from "./words";

type Props = {
  /** Verified, but not for much longer. */
  canRenew: boolean;
  check: { expiresAt: string | null; nameOnId: string | null; problem: string | null; status: Check["status"] } | null;
  isBuying: boolean;
  /** Their buyer profile waits for this. */
  isDraft: boolean;
  isSelling: boolean;
  /** The name can still be changed. */
  mayRename: boolean;
  /** Of the account. */
  name: string;
  /** Where they were asked for it. */
  next: string | null;
  /** Null when it comes with their plan. */
  price: string | null;
  /** The name on the ID, when the account may simply take it. */
  suggested: string | null;
};

/** One state, and the one thing to do next. */
export function IdentityState(props: Props) {
  const { check, isBuying, isDraft, isSelling, mayRename, name, next, price, suggested } = props;
  const { homes, invites, price: monthly } = PLANS.PLUS;
  /** Before the photos are taken: the check compares the two. */
  const named = (
    <div className={styles.name}>
      <p>Your account says <strong>{name}</strong>. {/\s/.test(name.trim()) ? "It has to be the name on your ID." : "Add your last name, as on your ID."}</p>
      {mayRename ? <ChangeName name={name} /> : null}
    </div>
  );
  const go = (words: string) => <ActionForm action={goToCheck} fields={next ? { next } : undefined}><SubmitButton className="button lg">{words}</SubmitButton></ActionForm>;
  switch (check?.status) {
    case "PAID":
      return <Part text="Have your driver's license, state ID or passport at hand. You also take a selfie. It works best on a phone." title={price ? "Paid. Now show your ID." : "Now show your ID"}>{named}{go("Start ID check")}</Part>;
    case "PROCESSING":
      return <Part text="This usually takes less than a minute. We'll tell you when it's done, so you can close this page." title="Stripe is checking your ID"><Status tone="wait">Checking</Status></Part>;
    case "FAILED":
      return <Part text={price ? "You don't pay again." : "You can try again."} title="That didn't work yet"><Alert tone="bad">{problemText(check.problem)}</Alert>{go("Try again")}{writeToUs() ? <p className="soft">Does it keep failing?<Words text={writeToUs()} /></p> : null}</Part>;
    case "OTHER_NAME":
      return (
        <Part text={`Your ID says ${check.nameOnId}. Your account says ${name || "nothing"}.`} title="The names don't match">
          {suggested ? (
            <>
              <ActionForm action={takeName}><SubmitButton className="button lg">Use {suggested}</SubmitButton></ActionForm>
              <p className="soft">Others still see only your first name and last initial.</p>
            </>
          ) : <p>Your account&apos;s name is on papers you sent us, so only we can change it.<Words text={writeToUs()} /></p>}
          <ActionForm action={tryAnotherId}><SubmitButton className="button secondary">Use another ID</SubmitButton></ActionForm>
          <p className="soft">You don&apos;t pay again.{suggested && writeToUs() ? <> Still stuck?<Words text={writeToUs()} /></> : null}</p>
        </Part>
      );
    case "VERIFIED": return <Verified {...props} until={check.expiresAt!}>{props.canRenew ? go(price ? `Renew for ${price}` : "Renew") : null}</Verified>;
    default:
      return (
        <Part
          text={`${isDraft && next === "/buyer/profile" ? "Your profile is ready. This is the last step before sellers can find you." : isBuying && isSelling ? "You do this before sellers can find you, and before you invite a buyer."
            : isSelling ? "You do this before you see whole profiles and invite." : "You do this before sellers can find you."} You'll meet at somebody's home, so both sides show who they are.`}
          title={price ? `Verify your ID, for ${price}` : "Verify your ID"}
        >
          {check?.status === "REFUNDED" ? <Alert>Your payment was refunded, so the last check doesn&apos;t count.</Alert> : null}
          <ol className={styles.steps}>
            {price ? <li><Icon name="money" size={24} /><span>Pay {price} once.</span></li> : null}
            <li><Icon name="doc" size={24} /><span>Take a photo of your driver&apos;s license, state ID or passport.</span></li>
            <li><Icon name="user" size={24} /><span>Take a selfie.</span></li>
          </ol>
          {named}
          {price ? <p>You never need another check. Others see &quot;ID verified&quot; for a year, and renewing it is up to you.</p> : <p>It comes with your plan.</p>}
          {go(price ? `Pay ${price} and start` : "Start ID check")}
          {price && isSelling ? <p className="soft">Plus comes with this check: {homes} homes and {invites} invites in {PLAN_DAYS} days, for {money(monthly)} a month. <PlansLink /></p> : null}
          <p className="soft">Stripe compares your face with the photo on your ID, and keeps the pictures. We keep the name on it, and compare its address when you verify a home. Nobody you meet on LiberDoor sees your ID. <a className="link" href="/privacy#id-check" target="_blank">What happens to your data</a></p>
          {price ? <p className="soft">If a photo doesn&apos;t work out, you try again without paying again.</p> : null}
          {writeToUs() ? <p className="soft">You don&apos;t want to take a selfie? We can look at your ID with you another way.<Words text={writeToUs()} /></p> : null}
        </Part>
      );
  }
}

function Verified({ children, isDraft, isSelling, next, until }: Props & { children: ReactNode; until: string }) {
  const isOver = new Date(until) < new Date();
  return (
    // A whole new page: with a Link the invite would open over this one, and close back onto it once it is sent.
    <Part text={isOver ? `Others saw "ID verified" until ${date(until)}. Everything else goes on as before.` : `Others see "ID verified" until ${date(until)}. You never need another check. Renewing is up to you.`} title="Your ID is verified">
      {children}
      {isDraft ? (
        <>
          <PublishAgain first />
          <p><Link className="link" href="/buyer/profile">Look over my profile first</Link></p>
        </>
      ) : <a className={children ? "button secondary lg" : "button lg"} href={next ?? (isSelling ? "/seller/properties" : "/buyer/profile")}>Continue</a>}
    </Part>
  );
}

function Part({ children, text, title }: { children: ReactNode; text: string; title: string }) {
  return <section className={`section ${styles.part}`}><h2>{title}</h2><p>{text}</p>{children}</section>;
}
