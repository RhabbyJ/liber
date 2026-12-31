"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode, type RefObject } from "react";
import { dealWords, systemLine } from "../../lib/deal-text";
import { clock, dateTime, dayName, timeSpan } from "../../lib/format";
import { useFreshPage } from "../../lib/fresh-page";
import { markPagesRead } from "../../lib/notification-client";
import { firstName } from "../../lib/person";
import { isOff, lengthText, tookBack, tourDay, tourEnd, tourWhen, WAY_IN, type Tour } from "../../lib/tour-times";
import { HomePhotoView } from "../home/photo";
import { ShowMore } from "../invites/show-more";
import { whereText } from "../invites/words";
import { StartLoi } from "../loi/start-loi";
import { Avatar } from "../ui/avatar";
import { Skeleton, Status } from "../ui/feedback";
import { PanelLink } from "../ui/panel-link";
import { toast } from "../ui/toast";
import type { Chat } from "./chat";
import { HELD_TOUR, nextTour, openProposal, profileHref, stateNow, whyClosed } from "./next-step";
import { OwnTime } from "./own-time";
import { isPassing, type Problem } from "./request";
import { answerTour, type TourChange } from "./sync";
import { Directions, suggested, TourSteps, TourTimes, wayTo } from "./tour-actions";
import actions from "./tour-actions.module.css";
import { TourDialog } from "./tour-dialog";
import styles from "./tour-list.module.css";
import { clashOf, momentsOf, partsOf, type MyTour, type TourPage } from "./tour-parts";
import { useClock } from "./use-clock";

/** Whatever is said or done in a chat comes with a message; reading it changes the counts here. */
const CONCERNS = ["loi", "message", "read"];
const chatHref = ({ id }: Chat) => `/messages/${id}`;

/** All tours of somebody, what comes next on top. `children` stands there as long as there is nothing. */
export function TourList({ children, moreHref, page: { asOf, past: pastOnes, tours } }: { children: ReactNode; moreHref: string; page: TourPage }) {
  const { now, zone } = useClock(momentsOf(tours));
  const router = useRouter();
  const box = useRef<HTMLDivElement>(null);
  const showNews = useNews(box);
  // The dialog keeps what was chosen when it is closed by accident.
  const [dialog, setDialog] = useState<{ chat: Chat; open: boolean } | null>(null);
  useFreshPage({ asOf, matters: ({ kind }) => CONCERNS.includes(kind) });

  async function answer({ chat, tour }: MyTour, change: TourChange) {
    const problem = await answerTour(chat.id, tour.id, change);
    if (problem) {
      // Only then is the tour no longer what stands here. Without a login or a connection this would lead away from the page.
      if (!isPassing(problem)) router.refresh();
      return problem;
    }
    toast(resultOf(change, tour));
    markPagesRead([chatHref(chat)]);
    await showNews(chat.id);
    return null;
  }

  const { days, past, today, turn, waiting } = partsOf(tours, now);
  const next = today.find(({ tour }) => !isOff(tour, now));
  const row = (one: MyTour) => ({
    chat: one.chat, clash: isOff(one.tour, now) || !one.tour.startsAt ? undefined : clashOf(one, tours, now), now, onAnswer: (change: TourChange) => answer(one, change),
    onTimes: () => setDialog({ chat: one.chat, open: true }), tour: one.tour, zone,
  });
  const agreed = (one: MyTour) => (isOff(one.tour, now) ? <CalledOff {...row(one)} /> : <Agreed {...row(one)} />);
  const planned = today.length + turn.length + days.length + waiting.length > 0;
  return (
    <>
      {planned || past.length ? (
        <div className={`stack loose ${styles.list}`} ref={box} tabIndex={-1}>
          {today.length ? (
            <Part title="Today">
              {next ? <Next {...row(next)} key={next.tour.id} /> : null}
              <Rows tours={today.filter((one) => one !== next)}>{agreed}</Rows>
            </Part>
          ) : null}
          {turn.length ? <Part title="Your turn"><Rows tours={turn}>{(one) => <Proposal {...row(one)} />}</Rows></Part> : null}
          {days.length ? (
            <Part title="Coming up">
              {days.map(({ day, tours: some }) => (
                <section className={`stack tight ${styles.day}`} key={day}>
                  <h3>{tourDay(some[0]!.tour.startsAt!, now)}</h3>
                  <Rows tours={some}>{agreed}</Rows>
                </section>
              ))}
            </Part>
          ) : null}
          {waiting.length ? <Part title="Waiting for an answer"><Rows tours={waiting}>{(one) => <Proposal {...row(one)} />}</Rows></Part> : null}
          {planned ? null : <p className="soft">Nothing is planned right now.</p>}
          {past.length ? (
            <Part title="Past">
              <Rows tours={past}>{(one) => <Past {...row(one)} />}</Rows>
              {pastOnes > past.length ? <ShowMore href={moreHref} label="Show more past tours" of={{ all: pastOnes, shown: past.length }} /> : null}
            </Part>
          ) : null}
        </div>
      ) : children}
      {dialog ? (
        <TourDialog
          chat={tours.find(({ chat }) => chat.id === dialog.chat.id)?.chat ?? dialog.chat} conversationId={dialog.chat.id} key={dialog.chat.id}
          onClose={() => setDialog({ ...dialog, open: false })}
          onSent={() => { toast(`Times sent to ${firstName(dialog.chat.person)}`); markPagesRead([chatHref(dialog.chat)]); void showNews(dialog.chat.id); }}
          open={dialog.open}
        />
      ) : null}
    </>
  );
}

/** What somebody hears after an answer: the tour they gave it for is somewhere else on the page now, or gone. */
function resultOf(change: TourChange, { startsAt }: Tour) {
  if (change.answer === "confirm") return `Tour confirmed for ${dateTime(change.at)}`;
  return change.answer === "decline" ? systemLine("TOUR_DECLINED", "you") : startsAt ? systemLine("TOUR_CANCELLED", "you") : tookBack("you");
}

/**
 * Reads the page again after something was done here, and is ready once it shows what came of it. What was pressed is mostly
 * gone by then: a keyboard goes on at the same chat, or at what stands in its place.
 */
function useNews(box: RefObject<HTMLElement | null>) {
  const router = useRouter();
  const [loading, load] = useTransition();
  const waiting = useRef<(() => void)[]>([]);
  useEffect(() => { if (!loading) for (const done of waiting.current.splice(0)) done(); }, [loading]);

  return async (chatId: string) => {
    const rows = () => Array.from(box.current?.querySelectorAll<HTMLElement>("[data-about]") ?? []);
    const place = rows().findIndex(({ dataset }) => dataset.about === chatId);
    await new Promise<void>((done) => { waiting.current.push(done); load(() => router.refresh()); });
    if (document.activeElement !== document.body) return;
    const left = rows();
    (left.find(({ dataset }) => dataset.about === chatId) ?? left[Math.min(place, left.length - 1)] ?? box.current)?.focus({ preventScroll: true });
  };
}

function Part({ children, title }: { children: ReactNode; title: string }) {
  return <section className="stack"><h2>{title}</h2>{children}</section>;
}

function Rows({ children, tours }: { children: (one: MyTour) => ReactNode; tours: MyTour[] }) {
  if (!tours.length) return null;
  return <ul className="rows">{tours.map((one) => <li className={`row ${styles.row}`} data-about={one.chat.id} key={one.tour.id} tabIndex={-1}>{children(one)}</li>)}</ul>;
}

type RowProps = {
  chat: Chat;
  /** Another tour at the same time. */
  clash?: string;
  now: Date;
  onAnswer: (change: TourChange) => Promise<Problem | null>;
  onTimes: () => void;
  tour: Tour;
  zone: string;
};

/** The next one of today, as large as a home on a map site. */
function Next(props: RowProps) {
  const { chat, clash, now, tour } = props;
  const { home, homeHref, id, person } = chat;
  const at = tour.startsAt!;
  const profile = profileHref(chat);
  const way = wayTo(chat);
  return (
    <article className={styles.next} data-about={id} tabIndex={-1}>
      <div className={styles.photo}><HomePhotoView home={home} photo={home.photos[0]} priority sizes="(max-width: 767px) 100vw, 340px" /></div>
      <div className={styles.text}>
        <div>
          <Status tone="good">{new Date(at) <= now ? `Now, until ${clock(tourEnd(at, tour.minutes))}` : `In ${timeSpan(at, now)}`}</Status>
          <p className={styles.clock}>{clock(at)}</p>
          <OwnTime at={at} />
          <p className="meta">{lengthText(tour.minutes)}</p>
        </div>
        <h3 className={styles.where}><Link href={homeHref}>{whereText(home)}</Link></h3>
        <p className={styles.person}><Avatar person={person} size={32} />{profile ? <PanelLink href={profile}>{person.name}</PanelLink> : person.name}<Unread chat={chat} /></p>
        <Notes agreed chat={chat} clash={clash} wayIn={tour.wayIn} />
        <div className="cluster">
          <Directions chat={chat} className="button" />
          <Link aria-label={openLabel(chat)} className={`button${way ? " secondary" : ""}`} href={chatHref(chat)}>Open chat</Link>
        </div>
        <TourSteps {...props} />
      </div>
    </article>
  );
}

function Agreed(props: RowProps) {
  const { chat, clash, tour } = props;
  return (
    <>
      <When at={tour.startsAt!}><strong>{clock(tour.startsAt!)}</strong><span className="meta">{lengthText(tour.minutes)}</span></When>
      <Who chat={chat} />
      <OpenChat chat={chat} />
      <div className={styles.more}>
        <Notes agreed chat={chat} clash={clash} wayIn={tour.wayIn} />
        <TourSteps {...props}><Directions chat={chat} /></TourSteps>
      </div>
    </>
  );
}

/** Somebody else called it off. It stays here until it would be over, so that nobody goes there who did not hear of it. */
function CalledOff({ chat, now, onTimes, tour }: RowProps) {
  return (
    <>
      <When at={tour.startsAt!}><s><strong>{clock(tour.startsAt!)}</strong></s></When>
      <Who chat={chat} />
      <OpenChat chat={chat} />
      <div className={styles.more}>
        <p>{chat.state.kind === "ended" ? `The tour is off. ${whyClosed(chat, now)}` : systemLine("TOUR_CANCELLED", firstName(chat.person))}</p>
        <Again chat={chat} now={now} onTimes={onTimes} />
      </div>
    </>
  );
}

function Proposal(props: RowProps) {
  const { chat, now, tour, zone } = props;
  const before = nextTour(chat.tours, now)?.startsAt;
  return (
    <>
      <p className={styles.said}>{suggested(chat, tour, now)}<span className="meta">{`${lengthText(tour.minutes)}${before ? `, instead of ${tourWhen(before, now, zone)}` : ""}`}</span></p>
      <Who chat={chat} />
      <OpenChat chat={chat} />
      <div className={styles.more}>
        <Notes chat={chat} />
        <TourTimes {...props} />
      </div>
    </>
  );
}

function Past({ chat, now, onTimes, tour }: RowProps) {
  const { id, letter, mayStartLetter, state } = chat;
  const at = tour.startsAt!;
  // After a tour the letter is the next step, so it takes the place of the button.
  const step = letter ? <Link className="button secondary sm" href={letter.href}>Open LOI</Link> : mayStartLetter ? <StartLoi className="button secondary sm" conversationId={id} /> : null;
  return (
    <>
      <div className={styles.when}><strong>{dayName(at, now)}</strong><span className="meta">{clock(at)}</span></div>
      <Who chat={chat} />
      {step ? <div className={styles.action}>{step}</div> : <OpenChat chat={chat} />}
      <div className={styles.more}>
        {state.kind === "ended" ? <p className="soft">{whyClosed(chat, now)}</p> : <Notes chat={chat} />}
        <Again chat={chat} now={now} onTimes={onTimes}>{step ? <Link aria-label={openLabel(chat)} className="link" href={chatHref(chat)}>Open chat</Link> : null}</Again>
      </div>
    </>
  );
}

/** The way to another tour, while nothing else is suggested or agreed. */
function Again({ chat, children, now, onTimes }: Pick<RowProps, "chat" | "now" | "onTimes"> & { children?: ReactNode }) {
  const may = stateNow(chat.state, now).kind === "open" && !nextTour(chat.tours, now) && !openProposal(chat.tours, now);
  if (!may && !children) return null;
  return <div className={actions.links}>{children}{may ? <button className="link" onClick={onTimes} type="button">Suggest another time</button> : null}</div>;
}

const When = ({ at, children }: { at: string; children: ReactNode }) => <div className={styles.when}>{children}<OwnTime at={at} /></div>;

/** A buyer tells tours apart by the home, a seller by the person who comes. */
function Who({ chat }: { chat: Chat }) {
  const { home, homeHref, person, role } = chat;
  const buying = role === "BUYER";
  const href = buying ? homeHref : profileHref(chat);
  const title = buying ? whereText(home) : person.name;
  return (
    <div className={styles.who}>
      {buying ? <span className={styles.thumb}><HomePhotoView home={home} label={false} photo={home.photos[0]} sizes="80px" /></span> : <Avatar person={person} size={48} />}
      <div className="row-text">
        <strong>{href ? <PanelLink href={href}>{title}</PanelLink> : title}{buying ? null : <Unread chat={chat} />}</strong>
        <span className="soft">{buying ? <>With {person.name}<Unread chat={chat} /></> : home.name}</span>
      </div>
    </div>
  );
}

function Unread({ chat: { muted, unread } }: { chat: Chat }) {
  return unread && !muted ? <span className={`count ${styles.unread}`}>{unread > 99 ? "99+" : unread}<span className="visually-hidden"> unread</span></span> : null;
}

const openLabel = ({ home, person }: Chat) => `Open chat with ${person.name} about ${home.name}`;
const OpenChat = ({ chat }: { chat: Chat }) => <div className={styles.action}><Link aria-label={openLabel(chat)} className="button secondary sm" href={chatHref(chat)}>Open chat</Link></div>;

/** What to know about a tour beside when and where it is. */
function Notes({ agreed = false, chat, clash, wayIn }: { agreed?: boolean; chat: Chat; clash?: string; wayIn?: string }) {
  const hold = chat.state.kind === "hold" ? dealWords(chat.state, chat.role) : null;
  if (!clash && !hold && !wayIn) return null;
  return (
    <div className={styles.notes}>
      {clash ? <p data-tone="wait">Overlaps with your {clash}</p> : null}
      {wayIn ? <p>{WAY_IN}{wayIn}</p> : null}
      {hold ? <><Status tone="wait">{hold.label}</Status><p className="meta">{hold.sentence}{agreed ? ` ${HELD_TOUR}` : ""}</p></> : null}
    </div>
  );
}

export function TourListSkeleton() {
  return (
    <div aria-busy="true" className="stack" role="status">
      <span className="visually-hidden">Loading</span>
      <Skeleton height={28} width={120} />
      <Skeleton card height={280} />
      <Skeleton height={28} width={160} />
      <Skeleton card height={112} />
      <Skeleton card height={112} />
    </div>
  );
}
