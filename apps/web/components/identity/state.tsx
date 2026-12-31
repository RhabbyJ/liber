import Link from "next/link";
import type { ReactNode } from "react";
import { date } from "../../lib/format";
import { goToCheck, takeName } from "../../server/identity/actions";
import type { Check } from "../../server/identity/check";
import { PublishAgain } from "../profile/findable";
import { Icon } from "../icon";
import { Alert, Status } from "../ui/feedback";
import { ActionForm, SubmitButton } from "../ui/form";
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
  /** Of the account. */
  name: string;
  /** Where they were asked for it. */
  next: string | null;
  price: string;
  /** The name on the ID, when the account may simply take it. */
  suggested: string | null;
};

/** One state, and the one thing to do next. */
export function IdentityState(props: Props) {
  const { check, isBuying, isSelling, name, next, price, suggested } = props;
  const go = (words: string) => <ActionForm action={goToCheck} fields={next ? { next } : undefined}><SubmitButton className="button lg">{words}</SubmitButton></ActionForm>;
  switch (check?.status) {
    case "PAID":
      return <Part text="Have your driver's license, state ID or passport at hand. You also take a selfie. It works best on a phone." title="Paid. Now show your ID.">{go("Start ID check")}</Part>;
    case "PROCESSING":
      return <Part text="This usually takes less than a minute. We'll tell you when it's done, so you can close this page." title="Stripe is checking your ID"><Status tone="wait">Checking</Status></Part>;
    case "FAILED":
      return <Part text="You don't pay again." title="That didn't work yet"><Alert tone="bad">{problemText(check.problem)}</Alert>{go("Try again")}</Part>;
    case "OTHER_NAME":
      return (
        <Part text={`Your ID says ${check.nameOnId}. Your account says ${name || "nothing"}.`} title="The names don't match">
          {suggested ? (
            <>
              <ActionForm action={takeName}><SubmitButton className="button lg">Use {suggested}</SubmitButton></ActionForm>
              <p className="soft">Others still see only your first name and last initial.</p>
            </>
          ) : <p>Your account&apos;s name is on papers you sent us, so only we can change it.</p>}
        </Part>
      );
    case "VERIFIED": return <Verified {...props} until={check.expiresAt!}>{props.canRenew ? go(`Renew for ${price}`) : null}</Verified>;
    default:
      return (
        <Part
          text={isBuying && isSelling ? "Before sellers can find you, and before you invite a buyer, we make sure you are who you say."
            : isSelling ? "Before you invite a buyer, we make sure you are who you say. Buyers do the same." : "Before sellers can find you, we make sure you are who you say. Sellers do the same."}
          title={`Verify your ID once, for ${price}`}
        >
          {check?.status === "REFUNDED" ? <Alert>Your payment was refunded, so the last check doesn&apos;t count.</Alert> : null}
          <ol className={styles.steps}>
            <li><Icon name="money" size={24} /><span>Pay {price}.</span></li>
            <li><Icon name="doc" size={24} /><span>Take a photo of your driver&apos;s license, state ID or passport.</span></li>
            <li><Icon name="user" size={24} /><span>Take a selfie.</span></li>
          </ol>
          {go(`Pay ${price} and start`)}
          <p className="soft">Stripe handles the payment and the check. Nobody you meet on LiberDoor sees your ID. If a photo doesn&apos;t work out, you try again without paying again.</p>
        </Part>
      );
  }
}

function Verified({ children, isDraft, isSelling, next, until }: Props & { children: ReactNode; until: string }) {
  const isOver = new Date(until) < new Date();
  return (
    // A whole new page: with a Link the invite would open over this one, and close back onto it once it is sent.
    <Part text={isOver ? `Your badge counted until ${date(until)}. Everything else goes on as before.` : `Your check counts until ${date(until)}.`} title="Your ID is verified">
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
