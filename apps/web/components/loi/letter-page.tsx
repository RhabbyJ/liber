import Link from "next/link";
import type { ReactNode } from "react";
import { dealWords, systemLine, type SystemEvent } from "../../lib/deal-text";
import { countOf } from "../../lib/format";
import { firstName } from "../../lib/person";
import type { LetterView, ShownVersion } from "../../server/loi/read";
import { Alert, Empty } from "../ui/feedback";
import { DetailBar } from "../ui/overlay";
import { Page } from "../ui/page";
import { Aligned } from "./aligned";
import { Desk } from "./desk";
import { fateOf } from "./history";
import { LetterBody, Money, versionOf } from "./letter-body";
import { AboutHome, LetterHead } from "./letter-head";
import { LetterLive } from "./letter-live";
import { LetterBar, LetterRail } from "./letter-rail";
import styles from "./letter.module.css";
import type { WriterProps } from "./writer";

/**
 * The exchange about one home: the newest version, what came before, and what this person can do now. `findable`: whether
 * sellers can find this person as a buyer, or null when that cannot be switched.
 */
export function LetterPage({ findable, letter }: { findable: boolean | null; letter: LetterView }) {
  const { conversationId, deal, letterIds, role, shown, state, versions, writing } = letter;
  const old = shown !== null && shown.number !== versions.length;
  // One frame for all of it, so that the desk stays when a first letter goes out, and shows the letter from its beginning.
  return (
    <Page width="wide">
      {shown || writing ? (
        <Desk first={!shown} writer={old ? null : writerOf(letter)}>
          {shown ? (
            <>
              <Bar letter={letter} />
              {old ? <Older letter={letter} shown={shown} /> : null}
              {state === "aligned" && !old ? <Aligned findable={findable} letter={letter} shown={shown} /> : <Reading letter={letter} old={old} shown={shown} />}
            </>
          ) : null}
        </Desk>
      ) : <Stopped letter={letter} />}
      <LetterLive
        asOf={new Date().toISOString()} conversationId={conversationId} deal={{ kind: deal.kind, text: deal.kind === "open" ? "The hold is lifted." : dealWords(deal, role).sentence }}
        letterIds={letterIds} until={state === "mine" || state === "theirs" ? versions.at(-1)!.deadline : null} {...standOf(letter)}
      />
    </Page>
  );
}

/** Where the exchange stands, and what the other person did for it, in the words of the chat. */
function standOf({ other, versions }: LetterView) {
  const { by, counter, ended, number = 0 } = versions.at(-1) ?? {};
  const how = ended?.how ?? "SUBMITTED";
  const sent: SystemEvent = versions.at(-2)?.ended?.how === "REPLACED" ? "LOI_CORRECTED" : counter ? "LOI_COUNTERED" : "LOI_SUBMITTED";
  const events: Partial<Record<typeof how, SystemEvent>> = by === "them"
    ? { EXPIRED: "LOI_EXPIRED", SUBMITTED: sent, WITHDRAWN: "LOI_WITHDRAWN" }
    : { AGREED: "LOI_AGREED", DECLINED: "LOI_DECLINED", EXPIRED: "LOI_EXPIRED" };
  const event = events[how];
  return { news: event ? systemLine(event, firstName(other), counter ? "counter" : null) : null, stand: `${number} ${how}` };
}

const backToChat = ({ conversationId, other }: LetterView) => ({ href: `/messages/${conversationId}`, label: `Chat with ${firstName(other)}` });

function Bar({ letter }: { letter: LetterView }) {
  const { forHome, home } = letter;
  return (
    <DetailBar
      actions={forHome > 1 ? <Link className="link" href={`/negotiations?home=${home.id}`}>Compare {countOf(forHome, "LOI")}</Link> : <Link className="link" href="/negotiations">All LOIs</Link>}
      back={backToChat(letter)}
    />
  );
}

/** Which version this is and what became of it, with the ones before and after it. */
function Older({ letter: { letterId, other, versions }, shown }: { letter: LetterView; shown: ShownVersion }) {
  const { number } = shown;
  const newest = versions.length;
  const to = (version: number, label: string) => <Link className="link" href={`/negotiations/${letterId}${version === newest ? "" : `?version=${version}`}`} prefetch={false}>{label}</Link>;
  return (
    <div className={styles.older}>
      <Alert action={<nav aria-label="Versions">{number > 1 ? to(number - 1, "Previous") : null}{to(number + 1, "Next")}{number + 1 < newest ? to(newest, "Newest") : null}</nav>}>
        <strong>Version {number} of {newest}</strong>, {fateOf(shown, firstName(other))}
      </Alert>
    </div>
  );
}

function Reading({ letter, old, shown }: { letter: LetterView; old: boolean; shown: ShownVersion }) {
  const money = <Money letter={letter} shown={shown} />;
  return (
    <>
      <div className={styles.desk}>
        <LetterHead letter={letter} shown={shown} />
        <div className={styles.rail}>
          {old ? <section aria-label="Your costs" className="card">{money}</section> : <LetterRail letter={letter} shown={shown}>{money}</LetterRail>}
        </div>
        <LetterBody letter={letter} shown={shown} />
      </div>
      {old ? null : <LetterBar letter={letter} shown={shown} />}
    </>
  );
}

/** The buyer had not submitted anything when it ended or went on hold. */
function Stopped({ letter }: { letter: LetterView }) {
  const { deal, home, role } = letter;
  const isHeld = deal.kind === "hold";
  const why: ReactNode = isHeld || deal.kind === "ended" ? dealWords(deal, role).sentence : null;
  const back = backToChat(letter);
  return (
    <>
      <DetailBar back={back} />
      <Empty actions={<Link className="button" href={back.href}>Open chat</Link>} icon="doc" title={isHeld ? "This LOI is on hold" : "This LOI can't go on"}>
        {why} {isHeld ? `What you wrote for ${home.name} is kept.` : `Your letter for ${home.name} was never submitted.`}
      </Empty>
    </>
  );
}

function writerOf(letter: LetterView): WriterProps | null {
  const { conversationId, home, letterId, other, own, role, sequence, state, versions, writing } = letter;
  if (!writing) return null;
  const newest = versions.at(-1);
  return {
    about: { askingPrice: home.price, inLosAngeles: writing.inLosAngeles, other: firstName(other), role, version: newest ? versionOf(letter, newest.by, "you") : "" },
    aboutHome: <AboutHome home={home} />, conversationId, counter: state === "mine" || role === "SELLER" || (state === "theirs" && Boolean(newest?.counter)), homeId: home.id, letterId, own,
    sequence, state, writing,
  };
}
