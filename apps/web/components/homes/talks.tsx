import Link from "next/link";
import { countOf } from "../../lib/format";
import { lettersHref } from "../../lib/property-steps";
import type { HomeTalks, InviteResults } from "../../server/homes/talks";
import { Status } from "../ui/feedback";
import styles from "./talks.module.css";

const invitesHref = (homeId: string) => `/seller/invites?home=${encodeURIComponent(homeId)}`;

/** Opened and not answered points to the price or the photos, not opened to the wrong buyers. With one invite its own line says it. */
export function Results({ homeId, results: { invited, opened, replied } }: { homeId: string; results: InviteResults }) {
  return invited < 2 ? null : <p className="soft"><Link className="link" href={invitesHref(homeId)}>{invited} invited, {opened} opened, {replied} replied</Link></p>;
}

/** What is going on about a home, each with the way there. Letters come first: the answer to one has a deadline. */
export function Talks({ homeId, talks: { conversationIds, invites, letters, onHold, yourTurn } }: { homeId: string; talks: HomeTalks }) {
  const all = invitesHref(homeId);
  return (
    <p className={styles.talks}>
      {letters ? (
        <span className={styles.letters}>
          <Link className="link" href={lettersHref(homeId)}>{countOf(letters, "LOI")}</Link>
          {yourTurn ? <Status tone="wait">Your turn</Status> : onHold ? <Status>{onHold < letters ? `${onHold} on hold` : "On hold"}</Status> : null}
        </span>
      ) : null}
      {conversationIds.length ? <Link className="link" href={conversationIds.length === 1 ? `/messages/${conversationIds[0]}` : all}>{countOf(conversationIds.length, "chat")}</Link> : null}
      {invites ? <Link className="link" href={all}>{countOf(invites, "invite")} waiting</Link> : null}
    </p>
  );
}
