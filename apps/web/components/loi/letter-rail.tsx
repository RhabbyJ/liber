import Link from "next/link";
import type { ReactNode } from "react";
import { dealWords, heldLetter } from "../../lib/deal-text";
import { date, endTime, exactMoney } from "../../lib/format";
import { firstName } from "../../lib/person";
import type { LetterView, ShownVersion } from "../../server/loi/read";
import { endText } from "../messaging/next-step";
import { TimeLeft } from "../ui/time";
import { AgainButton, AgreeButton, DeclineButton, WithdrawButton, type Answering } from "./answer-buttons";
import { EditButton } from "./desk";
import { contractText, glanceLine } from "./glance";
import styles from "./letter-rail.module.css";
import { BackButton } from "./outcome-buttons";
import { MissingPreApproval } from "./pre-approval";

type Props = { letter: LetterView; shown: ShownVersion };

/** Whose turn it is, until when, and what one can do about it. `children` is the money under it. */
export function LetterRail({ children, letter, shown }: Props & { children?: ReactNode }) {
  const paper = paperFor(letter);
  return (
    <section aria-label="Your answer" className="card">
      <Turn letter={letter} shown={shown} />
      {paper ? <MissingPreApproval evidence={paper} key={versionKey(letter)} /> : null}
      <Answers letter={letter} shown={shown} />
      {children ? <hr className="divider" /> : null}
      {children}
      <p className="fine">This is not an offer, a contract or a signature.</p>
    </section>
  );
}

function Turn({ letter: { contractWith, deal, other, role, state }, shown: { by, deadline, ended } }: Props) {
  const name = firstName(other);
  const at = ended ? date(ended.at) : "";
  const bound = contractText({ contractWith, selling: role === "SELLER" });
  const { link, sentence } = dealWords(deal, role);
  const hold = deal.kind === "hold" ? <p className="soft">{sentence}{link ? <> <Link className="link" href={link.href}>{link.label}</Link></> : null}</p> : null;
  const say = (title: string, text: ReactNode) => <div className={styles.turn}><h2>{title}</h2><p className="soft">{text}</p>{hold}</div>;
  // Nobody can answer now, and the time that is written in the letter runs on.
  if (hold && (state === "mine" || state === "theirs")) {
    return <div className={styles.turn}><h2>On hold</h2>{hold}<p className="soft">{heldLetter({ by: state === "mine" ? "you" : "them", until: deadline }, name, new Date())}</p></div>;
  }
  switch (state) {
    case "mine": return (
      <div className={styles.turn}>
        <h2>Your turn</h2>
        <p className="soft">Reply by {endTime(deadline)}</p>
        <TimeLeft className={`${styles.left} ${styles.beside}`} over="Time is up" until={deadline} />
        {bound ? <p>{bound}</p> : null}
      </div>
    );
    case "theirs": return (
      <div className={styles.turn}>
        <h2>Waiting for {name}</h2>
        <p className="soft">Until {endTime(deadline)}</p>
        <TimeLeft className={styles.left} over="Time is up" until={deadline} />
      </div>
    );
    case "declined": return say("Declined", `${by === "you" ? `${name} declined` : "You declined"} these terms on ${at}.`);
    case "fell": return hold ? <div className={styles.turn}>{hold}</div> : null; // the head of the page says it
    case "expired": return say("Expired", `${by === "you" ? `${name} didn't answer` : "You didn't answer"} by ${endTime(deadline)}.${hold ? " Once the hold is lifted, the same terms can be submitted again." : ""}`);
    case "withdrawn": return say("Withdrawn", `${by === "you" ? "You" : name} withdrew this version on ${at}.`);
    default: return say("Ended", deal.kind === "ended" ? endText(deal, role, name) : `This LOI ended on ${at}.`);
  }
}

const mayAnswer = ({ deal, state }: LetterView) => state === "mine" && deal.kind === "open";
/** Saying yes to a loan, now or once more, takes a pre-approval. Null when nothing is needed. */
const paperFor = ({ state, writing }: LetterView) => ((state === "mine" || state === "expired") && writing?.base?.financing.type === "LOAN" ? writing.evidence : null);
/** Another version needs new ids for its answers. */
const versionKey = ({ letterId, sequence }: LetterView) => `${letterId}-${sequence}`;
const answering = (letter: LetterView, { glance, price }: ShownVersion): Answering => ({
  agreedWith: letter.agreedWith, contractWith: letter.contractWith, facts: glanceLine(glance), held: letter.deal.kind === "hold", home: letter.home.name, letterId: letter.letterId, needsPaper: paperFor(letter)?.ready === false,
  other: firstName(letter.other), price: exactMoney(price), selling: letter.role === "SELLER", sequence: letter.sequence, tour: letter.writing?.tour ?? null,
});

const OpenChat = ({ className, letter: { conversationId } }: { className: string; letter: LetterView }) => <Link className={className} href={`/messages/${conversationId}`}>Open chat</Link>;

/** On phones the bar at the bottom has the main ones of these, and while somebody decides, all of them. */
function Answers({ letter, shown }: Props) {
  const [key, of] = [versionKey(letter), answering(letter, shown)];
  const { deal, state, writing } = letter;
  const isRunning = deal.kind !== "ended";
  if (mayAnswer(letter)) {
    return (
      <div className={`${styles.answers} ${styles.beside}`}>
        <div className={styles.main}>
          <AgreeButton className="block" key={`agree-${key}`} of={of} />
          {writing ? <EditButton className="button secondary block">{writing.changes ? "Continue your counter" : "Counter"}</EditButton> : null}
        </div>
        <DeclineButton className="button ghost block" key={`decline-${key}`} of={of} />
      </div>
    );
  }
  // During a hold one can still say no.
  if (state === "mine" && isRunning) return <div className={styles.answers}><DeclineButton className={`button ghost ${styles.only}`} key={`decline-${key}`} of={of} /></div>;
  if (state === "theirs" && isRunning) {
    return (
      <div className={styles.answers}>
        <div className={styles.main}><OpenChat className="button block" letter={letter} /></div>
        <div className={styles.quiet}>
          {writing ? <EditButton className="button ghost">{writing.changes ? "Continue your changes" : "Change it"}</EditButton> : null}
          <WithdrawButton className="button ghost" key={`withdraw-${key}`} of={of} />
        </div>
      </div>
    );
  }
  if (state === "expired" && writing) {
    return (
      <div className={styles.answers}>
        <div className={styles.main}><AgainButton className="block" key={`again-${key}`} of={of} /></div>
        <div className={styles.quiet}>
          <EditButton className="button ghost">{writing.changes ? "Continue your changes" : "Change the terms"}</EditButton>
          <OpenChat className="button ghost" letter={letter} />
        </div>
      </div>
    );
  }
  return (
    <div className={styles.answers}>
      <div className={styles.main}>
        {writing ? <EditButton className="button block">Start a new LOI</EditButton> : null}
        <OpenChat className="button secondary block" letter={letter} />
      </div>
      {state === "fell" && isRunning && letter.outcome?.by === "you" ? (
        <div className={styles.quiet}>
          <BackButton className="button ghost" of={{ home: letter.home.name, letterId: letter.letterId, name: firstName(letter.other), others: 0, role: letter.role, state }} />
        </div>
      ) : null}
      {writing || deal.kind !== "open" ? null : <p className="meta">Only {firstName(letter.other)} can start a new LOI.</p>}
    </div>
  );
}

/** On phones: the next step always in reach, and for whoever has to answer, the time that is left. */
export function LetterBar({ letter, shown }: Props) {
  const [key, of] = [versionKey(letter), answering(letter, shown)];
  const { state, writing } = letter;
  if (state === "mine" && !mayAnswer(letter)) return null;
  const buttons = () => {
    if (state === "mine") {
      return (
        <>
          <div className={styles.now}>
            <TimeLeft className={styles.left} over="Time is up" until={shown.deadline} />
            <DeclineButton className="link" key={`bar-decline-${key}`} of={of} />
          </div>
          {writing ? <EditButton className="button secondary">{writing.changes ? "Continue counter" : "Counter"}</EditButton> : null}
          <AgreeButton key={`bar-${key}`} of={of} />
        </>
      );
    }
    if (!writing || state === "theirs") return <OpenChat className="button" letter={letter} />;
    if (state === "expired") return <AgainButton key={`bar-again-${key}`} of={of} />;
    return <><OpenChat className="button secondary" letter={letter} /><EditButton className="button">Start a new LOI</EditButton></>;
  };
  return <div className={`action-bar ${styles.bar}`}>{buttons()}</div>;
}
