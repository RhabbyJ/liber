import Link from "next/link";
import type { ReactNode } from "react";
import { dealWords, type DealState } from "../../lib/deal-text";
import { date } from "../../lib/format";
import { priceText } from "../../lib/home-text";
import type { Part } from "../../lib/invite-list";
import { firstName } from "../../lib/person";
import type { InviteList, InviteRow } from "../../server/invites/lists";
import { HomeLine } from "../home/home-line";
import { endText } from "../messaging/next-step";
import { Status } from "../ui/feedback";
import { TimeLeft } from "../ui/time";
import { ChatNews } from "./chat-news";
import { ReceivedCard } from "./received-card";
import styles from "./received-list.module.css";
import { Unread } from "./unread";

const hrefOf = ({ id }: InviteRow) => `/buyer/invites/${id}`;

const WORDS: Record<Part, { none: string; title: string }> = {
  open: { none: "You're not in contact with a seller right now.", title: "In contact" },
  past: { none: "No past invites.", title: "Past" },
  waiting: { none: "Nothing is waiting for your reply.", title: "Waiting for your reply" },
};

/** One part of a buyer's invites: the ones to answer as large as homes on a map site, the others in rows. */
export function ReceivedList({ list: { part, rows }, more }: { list: InviteList; more: ReactNode }) {
  const { none, title } = WORDS[part];
  if (!rows.length) return <p className="soft">{none}</p>;
  return (
    <section className="stack">
      <h2 className="visually-hidden">{title}</h2>
      {part === "waiting"
        ? <div className="stack">{rows.map((row, index) => <Waiting first={index === 0} key={row.id} row={row} />)}</div>
        : <div className="rows">{rows.map((row) => <Row key={row.id} row={row} />)}</div>}
      {more}
    </section>
  );
}

function Waiting({ first, row }: { first: boolean; row: InviteRow }) {
  const { fit, home, message, person, seen, state } = row;
  return (
    <ReceivedCard first={first} fit={fit} fresh={!seen} home={home} href={hrefOf(row)} message={message} person={person}>
      {state.kind === "waiting"
        ? <TimeLeft exact over="Time is up" until={state.replyBy} what={`Reply to ${firstName(person)}`} />
        : <StateOf state={state} />}
    </ReceivedCard>
  );
}

/** The home, then who it is from and what goes on, or how it ended. */
function Row({ row }: { row: InviteRow }) {
  const { chat, conversationId, home, person, state } = row;
  return (
    <div className={`row ${styles.row}`}>
      <Link aria-label={`${priceText(home)}, ${home.name}`} className={`row-link ${styles.home}`} href={hrefOf(row)}><HomeLine home={home} /></Link>
      <strong className={styles.who}>{person.name}<Unread chat={chat} /></strong>
      <div className={styles.news}>
        {state.kind === "ended" ? <>{endText(state, "BUYER", firstName(person))}<span className="meta">{date(state.at)}</span></>
          : chat ? <ChatNews chat={chat} /> : <StateOf state={state} />}
      </div>
      {chat ? <Link className={`button secondary sm ${styles.chat}`} href={`/messages/${conversationId}`}>Open chat</Link> : null}
    </div>
  );
}

function StateOf({ state }: { state: DealState }) {
  const { label, tone } = dealWords(state, "BUYER");
  return <Status tone={tone === "info" ? undefined : tone}>{label}</Status>;
}
