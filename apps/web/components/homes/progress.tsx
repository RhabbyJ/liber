import { describes } from "@liber/validators";
import Link from "next/link";
import { countOf } from "../../lib/format";
import { TEST_HOME } from "../../lib/home-text";
import { buyersHref, statusText, type HomeStep } from "../../lib/property-steps";
import type { HomePage } from "../../server/homes/page";
import { Icon, type IconName } from "../icon";
import { Status } from "../ui/feedback";
import { NextStep } from "./next-step";
import styles from "./progress.module.css";
import { Results, Talks } from "./talks";

type Props = Pick<HomePage, "access" | "buyers" | "facts" | "missing" | "results" | "status" | "talks" | "watched"> & { quiet: boolean; step: HomeStep | null };

type Mark = { icon: IconName; text: string; tone: "bad" | "wait" };

/** Where the ownership stands is said in words right above, so the line itself only shows it. */
const MARKS: Partial<Record<HomePage["status"]["kind"], Mark>> = {
  IN_REVIEW: { icon: "clock", text: "In review", tone: "wait" },
  REJECTED: { icon: "info", text: "Not verified", tone: "bad" },
};

/** What is done and what is missing until buyers can be invited, with the one thing to do next. */
export function Progress({ access, buyers, facts, missing, quiet, results, status, step, talks, watched }: Props) {
  const { text, tone } = statusText(status);
  const isTest = status.kind === "READY" && status.test;
  const parts: { done: boolean; id: string; label: string; mark?: Mark }[] = [
    facts.address === null ? { done: false, id: "details", label: "Address" } : { done: described(facts), id: "details", label: "Details" },
    { done: !missing.includes("price"), id: "price", label: "Price" },
    { done: !missing.includes("photos"), id: "photos", label: "Photos" },
    { done: status.kind === "READY" && !isTest, id: "ownership", label: "Ownership", mark: MARKS[status.kind] },
  ];
  const explained = explain({ access, status });
  const found = buyers && fitText(buyers);
  return (
    <div className={styles.progress}>
      <div className={styles.status}>
        <Status tone={tone}>{text}</Status>
        {found ? <p className={`soft ${styles.explained}`}>{step?.href === buyersHref(facts.id) ? found : <Link className="link" href={buyersHref(facts.id)}>{found}</Link>}</p> : null}
        {watched ? <p className={`soft ${styles.explained}`}>We&apos;ll tell you about new buyers. <Link className="link" href="/saved/searches">Change</Link></p> : null}
        {explained ? <p className={`soft ${styles.explained}`}>{explained}</p> : null}
        {isTest ? <p className="meta">{TEST_HOME}</p> : null}
      </div>
      {talks ? <Talks homeId={facts.id} talks={talks} /> : null}
      <Results homeId={facts.id} results={results} />
      <ul className={styles.parts}>
        {parts.map(({ done, id, label, mark }) => (
          <li key={id}>
            <a data-done={done ? "" : undefined} href={`#${id}`}>
              <span aria-hidden="true" className={styles.tick} data-tone={done ? undefined : mark?.tone}>{done ? <Icon name="check" size={18} /> : mark ? <Icon name={mark.icon} size={18} /> : null}</span>
              {label}
              {done || mark ? <span className="visually-hidden">{done ? "Done" : mark?.text}</span> : <span className={styles.add}>Add</span>}
            </a>
          </li>
        ))}
      </ul>
      {missing.length ? <p className="meta">Buyers look at the price and photos first.</p> : null}
      {step ? <NextStep quiet={quiet} step={step} /> : null}
    </div>
  );
}

/** What nearly every buyer asks about first. */
function described({ baths, beds, lotSize, squareFeet, type }: HomePage["facts"]) {
  return describes(type).rooms ? beds !== null && baths !== null && squareFeet !== null : lotSize !== null;
}

/** That somebody wants this home is the reason for all the rest, so it stands there from the first day. */
function fitText({ close, exact }: NonNullable<Props["buyers"]>) {
  if (exact) return `${countOf(exact, "buyer")} ${exact === 1 ? "fits" : "fit"}`;
  return close ? `No buyer fits yet, ${close} ${close === 1 ? "comes" : "come"} close` : "No buyer fits yet";
}

function explain({ access, status }: Pick<Props, "access" | "status">) {
  const both = access === "APPROVED" ? null : "You can invite buyers once this and your account are approved.";
  switch (status.kind) {
    case "NEEDS_PROOF": return both ?? "You can invite buyers once it is.";
    case "IN_REVIEW": return both ?? "After that you can invite buyers.";
    case "REJECTED": return status.reason;
    case "READY": return access === "APPROVED" ? null : "You can invite buyers once your account is approved.";
    default: return null;
  }
}
