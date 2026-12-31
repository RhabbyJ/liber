import Link from "next/link";
import { countOf, endTime } from "../../lib/format";
import { invitesHref, lettersHref } from "../../lib/property-steps";
import type { HomeTalks, InviteResults } from "../../server/homes/talks";
import { Status } from "../ui/feedback";
import styles from "./talks.module.css";

/** Opened and not answered points to the price or the photos, not opened to the wrong buyers. With one invite its own line says it. */
export function Results({ homeId, results: { invited, opened, replied } }: { homeId: string; results: InviteResults }) {
  return invited < 2 ? null : <p className="soft"><Link className="link alone" href={invitesHref(homeId)}>{invited} invited, {opened} opened, {replied} replied</Link></p>;
}

const Held = ({ count, of }: { count: number; of: number }) => (count ? <Status>{count < of ? `${count} on hold` : "On hold"}</Status> : null);

/** What is going on about a home, each with the way there. Letters come first: the answer to one has a deadline. */
export function Talks({ homeId, talks: { asks, conversationIds, held, invites, letters, onHold, runsOut, yourTurn } }: { homeId: string; talks: HomeTalks }) {
  const all = invitesHref(homeId);
  return (
    <p className={styles.talks}>
      {letters ? (
        <span className={styles.letters}>
          <Link className="link alone" href={lettersHref(homeId)}>{countOf(letters, "LOI")}</Link>
          {yourTurn ? <Status tone="wait">Your turn</Status> : <Held count={onHold} of={letters} />}
          {runsOut && !yourTurn ? <span className="meta">Runs out {endTime(runsOut)}</span> : null}
        </span>
      ) : null}
      {conversationIds.length ? (
        <span className={styles.letters}>
          <Link className="link alone" href={conversationIds.length === 1 ? `/messages/${conversationIds[0]}` : all}>{countOf(conversationIds.length, "chat")}</Link>
          {asks.length ? <Status tone="wait">Your turn</Status> : <Held count={held.chats} of={conversationIds.length} />}
        </span>
      ) : null}
      {invites ? <span className={styles.letters}><Link className="link alone" href={all}>{countOf(invites, "invite")}{held.invites ? "" : " waiting"}</Link><Held count={held.invites} of={invites} /></span> : null}
    </p>
  );
}
