import Link from "next/link";
import type { ReactNode } from "react";
import { dealWords, type DealState } from "../../lib/deal-text";
import { date } from "../../lib/format";
import { worstFirst } from "../../lib/match";
import { firstName } from "../../lib/person";
import { HomeNote } from "../buyer/note";
import type { ReceivedInvite } from "../../server/invites/received";
import { FitBar, MatchList, matchHeadline } from "../home/match-list";
import { StartLoi } from "../loi/start-loi";
import { endText, heldWords, whyClosed } from "../messaging/next-step";
import { Shows } from "../shell/shows";
import { DetailBar } from "../ui/overlay";
import { Page } from "../ui/page";
import { Ago, TimeLeft } from "../ui/time";
import { AnswerButton, Answering } from "./answering";
import { ChatNews } from "./chat-news";
import { DeclineInvite } from "./end-invite";
import { InviteMenu } from "./invite-menu";
import { InvitedHome } from "./invited-home";
import { From, Words } from "./letter";
import { LiveRefresh } from "./live-refresh";
import styles from "./received-invite.module.css";
import { SeenMark } from "./seen-mark";
import { StillInterested } from "./still-interested";
import { holdText, MANUAL_ONLY } from "./words";

type Props = { invite: ReceivedInvite };

/** An invite for its buyer: the home, how it fits, what the seller wrote, and the answer. It stays the home's page after the reply. */
export function ReceivedInviteView({ asOf, invite }: Props & { asOf: string }) {
  const { blocked, conversationId, fit, full, home, id, message, note, openingId, replied, seller, state, unseen } = invite;
  const name = firstName(seller);
  return (
    <Page width="wide">
      <DetailBar
        actions={<InviteMenu blocked={blocked} conversationId={conversationId} inviteId={id} message={message} name={name} openingId={openingId} />}
        back={{ href: "/buyer/invites", label: "Invites" }}
      />
      <Answering conversationId={conversationId} name={name} replied={replied} over={whyClosed({ answered: replied, person: seller, role: "BUYER", state }, new Date(asOf))}>
        <InvitedHome
          aside={<Card invite={invite} />}
          heading="h1"
          home={home}
          jump={fit.length ? <a className="link alone" href="#fit">{matchHeadline(fit)}</a> : null}
          photos={full}
          verified={state.kind === "open" || state.kind === "waiting"}
        >
          {fit.length ? (
            <section className={`section ${styles.fit}`} id="fit">
              <div className="spread"><h2>How it fits you</h2><span className="soft">{matchHeadline(fit)}</span></div>
              <FitBar lines={fit} />
              <MatchList lines={worstFirst(fit)} reader="BUYER" />
            </section>
          ) : null}
          <section className="section"><HomeNote inviteId={id} name={home.name} note={note} /></section>
        </InvitedHome>
        <Bar invite={invite} />
      </Answering>
      {/* Before a reply this page says everything that the chat would. Afterwards a tour can be called off there. */}
      {replied ? null : <Shows pages={[`/messages/${conversationId}`]} />}
      {unseen ? <SeenMark inviteId={id} seq={unseen} /> : null}
      <LiveRefresh asOf={asOf} marksRead={unseen !== null} until={state.kind === "waiting" ? state.replyBy : undefined} />
    </Page>
  );
}

function Card({ invite }: Props) {
  switch (invite.state.kind) {
    case "waiting": return <Waiting invite={invite} />;
    case "open": return <Talking invite={invite} />;
    case "hold": return <OnHold invite={invite} />;
    case "ended": return <Ended invite={invite} />;
  }
}

/** Who it is from; every state of the card begins with it. */
function Frame({ children, invite: { idVerified, seller, sentAt } }: { children: ReactNode; invite: ReceivedInvite }) {
  return (
    <section aria-label={`Invite from ${seller.name}`} className="card">
      <From idVerified={idVerified} person={seller}>Invited you <Ago at={sentAt} sentence /></From>
      {children}
    </section>
  );
}

function Message({ invite: { message, reminder } }: { invite: ReceivedInvite }) {
  return (
    <>
      <Words>{message}</Words>
      {reminder ? <Words>{reminder.text} <Ago at={reminder.at} className="meta" /></Words> : null}
    </>
  );
}

function Waiting({ invite }: Props) {
  const { chats, id, seller } = invite;
  return (
    <Frame invite={invite}>
      <Message invite={invite} />
      <div className={styles.answer}>
        <Due invite={invite} />
        {chats ? (
          <div className={styles.buttons}>
            <AnswerButton className="button block" way="reply">Reply</AnswerButton>
            <AnswerButton className="button secondary block" way="tour">Request a tour</AnswerButton>
          </div>
        ) : <p className="soft">You can&apos;t reply right now. Try again a little later.</p>}
        <DeclineInvite className="button ghost block" inviteId={id} name={firstName(seller)} />
      </div>
      <p className="fine">{MANUAL_ONLY}</p>
    </Frame>
  );
}

/** "Reply to Nora within 23 hours", and when that is. */
function Due({ invite: { seller, state } }: Props) {
  return state.kind === "waiting" ? <TimeLeft className={styles.due} exact over="Time is up" until={state.replyBy} what={`Reply to ${firstName(seller)}`} /> : null;
}

function Talking({ invite }: Props) {
  const { chat, conversationId } = invite;
  return (
    <Frame invite={invite}>
      {chat ? (
        <>
          <div className={styles.news}><ChatNews chat={chat} roomy /></div>
          <div className={styles.buttons}>
            <OpenChat className="button block" conversationId={conversationId} unread={chat.unread} />
            {chat.tours.length ? null : <AnswerButton className="button secondary block" way="tour">Request a tour</AnswerButton>}
          </div>
          {chat.letter
            ? <Link className="button ghost block" href={chat.letter.href}>Open LOI</Link>
            : <StartLoi className="button ghost block" conversationId={conversationId} />}
        </>
      ) : <p className="soft">Messages are closed right now. Try again a little later.</p>}
    </Frame>
  );
}

function OnHold({ invite }: { invite: ReceivedInvite }) {
  const { chat, chats, conversationId, id, replied, seller, state } = invite;
  const { link, sentence } = dealWords(state, "BUYER");
  const held = chat ? heldWords(chat, new Date()) : null;
  return (
    <Frame invite={invite}>
      {replied ? null : <Message invite={invite} />}
      <p>{replied ? sentence : holdText(state, "BUYER", firstName(seller))}</p>
      {held ? <p className="soft">{held}</p> : null}
      {link ? <Link className="button secondary block" href={link.href}>{link.label}</Link> : null}
      {replied && chats ? <OpenChat className="button secondary block" conversationId={conversationId} /> : null}
      {replied ? null : <DeclineInvite className="button ghost block" inviteId={id} name={firstName(seller)} />}
    </Frame>
  );
}

function Ended({ invite }: { invite: ReceivedInvite }) {
  const { again, chats, conversationId, id, mayAsk, replied, seller, state } = invite;
  if (state.kind !== "ended") return null;
  const next = stillPossible(invite, state);
  return (
    <Frame invite={invite}>
      {replied ? null : <Message invite={invite} />}
      <div className="stack tight">
        <p><strong>{endText(state, "BUYER", firstName(seller))}</strong> <span className={`meta ${styles.date}`}>{date(state.at)}</span></p>
        {next ? <p className="soft">{next}</p> : null}
      </div>
      {again ? <Link className="button block" href={`/buyer/invites/${again}`}>See the new invite</Link>
        : mayAsk ? <StillInterested className={`button block${state.reason === "EXPIRED" ? "" : " secondary"}`} inviteId={id} /> : null}
      {replied && chats ? <OpenChat className="button secondary block" conversationId={conversationId}>Read the chat</OpenChat> : null}
    </Frame>
  );
}

/** Nothing here may give away a block by the seller: they can invite again, as far as this buyer knows. */
function stillPossible({ again, blocked, full, mayAsk, online, seller }: ReceivedInvite, { interestedAt, reason }: Extract<DealState, { kind: "ended" }>): ReactNode {
  const name = firstName(seller);
  if (again) return `${name} has invited you again.`;
  if (blocked) return <Link className="link" href="/account#blocked">See who you blocked</Link>;
  switch (reason) {
    case "DECLINED_BY_YOU":
    case "ENDED_BY_YOU":
    case "EXPIRED":
      if (!full) return "This home is no longer available.";
      if (!online) return <>Your profile isn&apos;t online, so nobody can invite you. <Link className="link" href="/buyer/profile">Open your profile</Link></>;
      if (interestedAt) return `You told ${name} on ${date(interestedAt)} that you're still interested.`;
      if (reason === "DECLINED_BY_YOU") return mayAsk ? `If you change your mind, let ${name} know.` : `If you change your mind, ${name} has to invite you again.`;
      return `${name} can invite you again.`;
    case "BLOCKED_BY_YOU": return `${name} can invite you again.`;
    case "SOLD": return "";
    default: return online ? <>Other sellers can still find you. <Link className="link" href="/buyer/invites">See your invites</Link></>
      : <>Your profile isn&apos;t online, so nobody can invite you. <Link className="link" href="/buyer/profile">Open your profile</Link></>;
  }
}

function OpenChat({ children = "Open chat", className, conversationId, unread = 0 }: { children?: ReactNode; className: string; conversationId: string; unread?: number }) {
  return (
    <Link className={className} href={`/messages/${conversationId}`}>
      {children}{unread ? <span className="count">{unread}<span className="visually-hidden"> unread</span></span> : null}
    </Link>
  );
}

/** On phones the main action is always in reach, with whom it is for and the time that is left. */
function Bar({ invite }: Props) {
  const { chat, chats, conversationId, state } = invite;
  if (state.kind === "waiting" && chats) {
    return (
      <div className={`action-bar ${styles.bar}`}>
        <Due invite={invite} />
        <AnswerButton className="button secondary" way="tour">Request a tour</AnswerButton>
        <AnswerButton className="button" way="reply">Reply</AnswerButton>
      </div>
    );
  }
  if (state.kind !== "open" || !chat) return null;
  return (
    <div className="action-bar">
      {chat.tours.length ? null : <AnswerButton className="button secondary" way="tour">Request a tour</AnswerButton>}
      <OpenChat className="button" conversationId={conversationId} unread={chat.unread} />
    </div>
  );
}
