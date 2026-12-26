import Link from "next/link";
import type { ReactNode } from "react";
import { dealWords } from "../../lib/deal-text";
import { date } from "../../lib/format";
import { priceText } from "../../lib/home-text";
import type { Part } from "../../lib/invite-list";
import { nextStepLink } from "../../lib/invite-next";
import { firstName } from "../../lib/person";
import { homeHref } from "../../lib/property-steps";
import type { SentInvites, SentRow } from "../../server/invites/sent";
import { HomePhotoView } from "../home/photo";
import { endText } from "../messaging/next-step";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import { Status } from "../ui/feedback";
import { PanelLink } from "../ui/panel-link";
import { TimeLeft } from "../ui/time";
import { ChatNews } from "./chat-news";
import { RemindButton, SentMenu } from "./sent-actions";
import styles from "./sent-list.module.css";
import { holdText } from "./words";
import { Unread } from "./unread";

const WORDS: Record<Part, { none: string; title: string }> = {
  open: { none: "You're not in contact with a buyer right now.", title: "In contact" },
  past: { none: "No past invites.", title: "Past" },
  waiting: { none: "Nothing is waiting for a reply.", title: "Waiting for a reply" },
};

/** One part of a seller's invites: who has still to reply, who they are in contact with, or what became of the others. */
export function SentList({ list: { part, rows }, more }: { list: SentInvites; more: ReactNode }) {
  const { none, title } = WORDS[part];
  if (!rows.length) return <p className="soft">{none}</p>;
  const One = { open: Open, past: Past, waiting: Waiting }[part];
  return (
    <section className={`stack ${styles.list}`}>
      <h2 className="visually-hidden">{title}</h2>
      <div className="rows">{rows.map((row) => <One key={row.id} row={row} />)}</div>
      {more}
    </section>
  );
}

type Shown = { row: SentRow };

const chatOf = ({ chats, conversationId }: SentRow) => (chats ? `/messages/${conversationId}` : null);

/** Who got it and for which home, then what is going on, then what one can do. The row leads to the buyer, or to the chat once they left. */
function Row({ action, children, menu, row }: { action?: ReactNode; children: ReactNode; menu?: ReactNode; row: SentRow }) {
  const { buyerProfileId, chat, home, open, person } = row;
  const href = open ? `/buyers/${buyerProfileId}?home=${home.id}` : chatOf(row);
  const who = (
    <>
      <span className={styles.picture}>
        <span className={styles.photo}><HomePhotoView home={home} label={false} photo={home.photos[0]} sizes="72px" /></span>
        <Avatar person={person} size={32} />
      </span>
      <span className="row-text">
        <strong className={styles.name}>{person.name}<Unread chat={chat} /></strong>
        <Counts className="soft" parts={[priceText(home), home.name]} />
      </span>
    </>
  );
  return (
    <div className={`row ${styles.row}`} data-menu={menu ? "" : undefined}>
      {href ? <PanelLink className={`row-link ${styles.who}`} href={href}>{who}</PanelLink> : <div className={styles.who}>{who}</div>}
      <div className={styles.what}>{children}</div>
      {action ? <div className={styles.action}>{action}</div> : null}
      {menu ? <div className={styles.menu}>{menu}</div> : null}
    </div>
  );
}

/** Only the seller of a home can have it verified again. */
const homeOnHold = ({ home, state }: SentRow) => (
  state.kind === "hold" && state.cause === "home" ? <Link className="button secondary sm" href={homeHref(home.id, "ownership")}>See this home</Link> : null);

function Waiting({ row }: Shown) {
  const { chats, id, person, reminder, seen, sentAt, state } = row;
  const name = firstName(person);
  const canRemind = chats && state.kind === "waiting" && reminder && "at" in reminder;
  return (
    <Row
      action={canRemind ? <RemindButton at={reminder.at} inviteId={id} name={name} /> : homeOnHold(row)}
      menu={<SentMenu chatHref={chatOf(row)} inviteId={id} name={name} sentAt={sentAt} />}
      row={row}
    >
      {state.kind === "waiting" ? (
        <>
          {/* Not urgent for the seller: the other one has to act. */}
          <TimeLeft className={styles.left} exact until={state.replyBy} urgentHours={0} />
          <span className="meta">{seen ? "Seen" : "Not seen yet"}{reminder && "sentAt" in reminder ? ", reminder sent" : ""}</span>
        </>
      ) : <><Status tone="wait">On hold</Status><span className="meta">{holdText(state, "SELLER", name)}</span></>}
    </Row>
  );
}

function Open({ row }: Shown) {
  const { chat, state } = row;
  const href = chatOf(row);
  return (
    <Row action={homeOnHold(row) ?? (href ? <Link className="button secondary sm" href={href}>Open chat</Link> : null)} row={row}>
      {state.kind === "hold" ? <><Status tone="wait">On hold</Status><span className="meta">{dealWords(state, "SELLER").sentence}</span></>
        : chat ? <ChatNews chat={chat} /> : <Status tone="good">In contact</Status>}
    </Row>
  );
}

function Past({ row }: Shown) {
  const { buyerProfileId, home, next, person, state } = row;
  const step = next && nextStepLink(next, { buyerProfileId, homeId: home.id });
  return (
    <Row action={step ? <PanelLink className="button secondary sm" href={step.href}>{step.label}</PanelLink> : null} row={row}>
      {state.kind !== "ended" ? null
        : state.interestedAt ? <><Status tone="good">{dealWords(state, "SELLER").label}</Status><span className="meta">{date(state.interestedAt)}</span></>
        : <>{endText(state, "SELLER", firstName(person))}<span className="meta">{date(state.at)}</span></>}
    </Row>
  );
}
