"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { systemLine } from "../../lib/deal-text";
import { useOnline } from "../../lib/online";
import { firstName } from "../../lib/person";
import { isOff, timesText, tookBack, tourState, type Tour } from "../../lib/tour-times";
import { Icon } from "../icon";
import { arrange, lastOf, type Outgoing } from "./arrange";
import type { Chat, Line, Thread } from "./chat";
import { dayTitle, fullTime, wholeDay } from "./clock";
import { LetterCard } from "./letter-card";
import { InviteLine, Message, moveBetweenMenus, NotSent } from "./message";
import { nextTour, openProposal, stateNow, whyClosed } from "./next-step";
import { letGo } from "./state";
import { leaveLine, readNewer, readOlder, sawUpTo } from "./sync";
import styles from "./thread-lines.module.css";
import { TourCard } from "./tour-card";
import { useChatScroll } from "./use-chat-scroll";

/** Everything that was said and done, newest at the bottom, with the place where the reader is. */
export function ThreadLines({ chat, found, goesOn, letters, lines, more, now, onReport, onTimes, outgoing, tours, zone }: {
  chat: Chat;
  /** The line a search has led to. */
  found?: number;
  /** Newer ones than these are missing here. */
  goesOn: boolean;
  letters: Thread["letters"];
  lines: Line[];
  /** There are older ones. */
  more: boolean;
  now: Date;
  onReport: (line: Line) => void;
  onTimes: () => void;
  outgoing: Outgoing[];
  tours: Record<string, Tour>;
  zone: string;
}) {
  const { id, person, readSeq, unread } = chat;
  const name = firstName(person);
  const end = lines.at(-1)?.seq ?? 0;
  /** How things stood when somebody opened the chat, or came back to it. */
  const [opened, setOpened] = useState({ last: end, read: unread ? readSeq : null, times: 0 });
  const [answered, setAnswered] = useState(false);
  const [picked, setPicked] = useState<string | null>(null);
  const acted = lines.some(({ by, event, seq }) => by === "me" && event && seq > opened.last);
  // The mark stands until the reader answers in one way or another. Before the older lines are there nobody knows where it belongs.
  const known = !more || (lines[0]?.seq ?? 0) <= (opened.read ?? 0) + 1;
  const newFrom = opened.read === null || answered || acted || !known ? undefined : lines.find(({ by, seq }) => by === "them" && seq > opened.read!)?.seq;
  // How it ended is written at the bottom, where the box to write in was.
  const told = chat.state.kind === "ended" && lines.at(-1)?.event === "DEAL_ENDED" ? lines.slice(0, -1) : lines;
  const items = useMemo(() => arrange(told, outgoing, { newFrom, zone }), [told, newFrom, outgoing, zone]);

  const { box, place, toEnd, toStart } = useChatScroll({ end, goesOn, last: items.at(-1)?.key, onSeen: (seq) => sawUpTo(id, seq) });

  // Whoever writes or suggests times wants to see that, wherever they were reading. A search leaves its line for that by itself.
  const sent = outgoing.at(-1)?.clientId;
  const asked = lastOf(lines, ({ by, event, seq }) => by === "me" && event === "TOUR_PROPOSED" && seq > opened.last)?.id;
  const [did, setDid] = useState({ asked, sent });
  if ((sent && sent !== did.sent) || asked !== did.asked) {
    setDid({ asked, sent: sent ?? did.sent });
    if (!found) setAnswered(true);
  }
  useEffect(() => { if (answered) toEnd(); }, [answered, did, toEnd]);

  // What came while nobody was looking is marked for whoever comes back, as when they open the chat.
  useComingBack(() => {
    if (!unread || place !== "end") return;
    setAnswered(false);
    setOpened({ last: end, read: readSeq, times: opened.times + 1 });
  });
  useLayoutEffect(() => { if (opened.times) toStart(); }, [opened.times, toStart]);

  useEffect(() => { if (place === "end") letGo(id); }, [end, id, place]);

  const newest = goesOn ? undefined : lastOf(items, (item) => item.kind === "bubble" && item.by === "me")?.key;
  const reachable = lastOf(items, (item) => item.kind === "invite" || (item.kind === "bubble" && !item.line?.removed))?.key;
  // What the reader wrote needs no voice, but what they did does: the button they pressed is gone.
  const heard = goesOn ? undefined : lastOf(lines, ({ by, event, seq }) => (by !== "me" || Boolean(event)) && seq > opened.last);
  const failed = outgoing.filter(({ error }) => error);
  /** Nothing is suggested or agreed, and something could be. */
  const isFree = stateNow(chat.state, now).kind === "open" && !nextTour(chat.tours, now) && !openProposal(chat.tours, now);
  const lastAsked = goesOn ? undefined : lastOf(lines, ({ event }) => event === "TOUR_PROPOSED")?.id;
  /** The version somebody can answer is a card, unless something has happened to it since. The ones before it are lines of the story. */
  const lastLetter = goesOn || !(chat.letter?.deadline || chat.letter?.held) ? undefined : lastOf(lines, ({ event }) => Boolean(event?.startsWith("LOI_")));
  const openLetter = SUBMITTED.includes(lastLetter?.event ?? "") ? lastLetter?.id : undefined;

  function pick({ defaultPrevented, target }: MouseEvent) {
    if (defaultPrevented || !(target instanceof Element) || target.closest("a, button, [role=menu]")) return;
    const key = target.closest<HTMLElement>("[data-key]")?.dataset.key;
    // Selecting text is not a tap.
    setPicked(!key || key === picked || window.getSelection()?.toString() ? null : key);
  }

  const aboutOf = ({ ref = "" }: Line): About => ({ letter: letters[ref], tour: tours[ref] });
  function card(line: Line, tour: Tour) {
    return <li className={styles.tour} data-by={line.by} data-seq={line.seq} key={line.id}><TourCard chat={chat} now={now} onTimes={onTimes} tour={tour} /></li>;
  }

  return (
    <div className={styles.frame}>
      <div aria-label={`Messages with ${name}`} className={styles.box} onClick={pick} onScroll={() => setPicked(null)} ref={box} role="region" tabIndex={0}>
        <div className={styles.content}>
          {more ? <Edge box={box} label="older" onRead={() => readOlder(id)} seq={lines[0]?.seq} /> : null}
          <ol className={styles.lines} onKeyDown={moveBetweenMenus}>
            {items.map((item, index) => {
              if (item.kind === "day") return <li className={styles.day} data-start={items[index + 1]?.kind === "new" ? "" : undefined} key={item.key}><span data-date={wholeDay(item.at, zone)}>{dayTitle(item.at, now, zone)}</span></li>;
              if (item.kind === "new") return <li className={styles.new} data-start={items[index - 1]?.kind === "day" ? undefined : ""} key={item.key}>New</li>;
              const { key, line } = item;
              const shown = { found: line !== undefined && line.seq === found, now, onReport, picked: picked === key, reachable: reachable === key, zone };
              if (item.kind === "bubble") return <Message {...shown} bubble={item} chatId={id} key={key} name={name} newest={newest === key} />;
              if (item.kind === "invite") return <InviteLine {...shown} chat={chat} key={key} line={item.line} />;
              const about = aboutOf(item.line);
              const { tour } = about;
              const state = tour && tourState(tour, now);
              if (tour && chat.state.kind !== "ended") {
                if (item.kind === "tour" && (state === "PROPOSED" || state === "CONFIRMED")) return card(item.line, tour);
                // Nobody should go there who has not heard that it is off.
                if (item.line.event === "TOUR_CANCELLED" && isFree && isOff(tour, now)) return card(item.line, tour);
              }
              if (item.line.id === openLetter) return <li className={styles.tour} data-by={item.line.by} data-seq={item.line.seq} key={key}><LetterCard chat={chat} counter={about.letter?.about === "counter"} /></li>;
              // Times that are settled are only a line of the story.
              return (
                <Happened about={about} key={key} line={item.line} name={name} now={now} zone={zone}>
                  {state === "missed" && isFree && item.line.id === lastAsked ? <Missed one={tour!.slots.length === 1} onTimes={onTimes} /> : null}
                </Happened>
              );
            })}
            {failed.length ? <NotSent chatId={id} failed={failed} /> : null}
          </ol>
          {goesOn ? <Edge box={box} label="newer" onRead={() => readNewer(id)} seq={end} /> : null}
        </div>
      </div>
      {place === "far" || (place === "near" && unread) ? (
        <button
          aria-label={unread ? `To the newest message, ${unread} new` : "To the newest message"} className={`icon-button ${styles.latest}`}
          onClick={() => { if (goesOn) leaveLine(); else toEnd(true); }} type="button"
        >
          <Icon name="chevron-down" size={22} />
          {unread ? <span aria-hidden="true" className="count">{unread > 99 ? "99+" : unread}</span> : null}
        </button>
      ) : null}
      {/* How it ended is said in the words at the bottom, which know why. */}
      <p aria-live="polite" className="visually-hidden">
        {!heard ? "" : heard.event === "DEAL_ENDED" ? whyClosed(chat, now) ?? "" : heard.event ? saying(heard, name, now, aboutOf(heard)) : `${name}: ${heard.text}`}
      </p>
    </div>
  );
}

/** Somebody looks at this window again. */
function useComingBack(back: () => void) {
  const current = useRef(back);
  useEffect(() => { current.current = back; });
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") current.current(); };
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, []);
}

/** Loads more lines before the reader gets to this end, and says so when that fails. `seq` changes with every part that has arrived. */
function Edge({ box, label, onRead, seq }: { box: RefObject<HTMLDivElement | null>; label: "newer" | "older"; onRead: () => Promise<boolean>; seq?: number }) {
  const mark = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const isOnline = useOnline();
  const [wasOnline, setWasOnline] = useState(isOnline);
  if (isOnline !== wasOnline) {
    setWasOnline(isOnline);
    setFailed(false); // another try with the network back
  }
  const read = async () => setFailed(!(await onRead()));

  useEffect(() => {
    if (failed || !mark.current) return;
    const near = new IntersectionObserver(([entry]) => { if (entry?.isIntersecting) void read(); }, { root: box.current, rootMargin: "1600px 0px" });
    near.observe(mark.current);
    return () => near.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed, seq]);

  return (
    <div className={styles.edge} ref={mark}>
      {failed
        ? <button className="button secondary sm" onClick={() => void read()} type="button">Load {label} messages</button>
        : <span className="spinner" role="status"><span className="visually-hidden">Loading {label} messages</span></span>}
    </div>
  );
}

/** The tour or the letter of intent that a line is about. */
type About = { letter?: Thread["letters"][string]; tour?: Tour };

function Happened({ about, children, line, name, now, zone }: { about: About; children?: ReactNode; line: Line; name: string; now: Date; zone: string }) {
  return (
    <li className={styles.event} data-seq={line.seq} title={fullTime(line.at, now, zone)}>
      {saying(line, name, now, about)}
      {about.letter ? <>{" "}<Link className="link" href={about.letter.href}>View LOI</Link></> : null}
      {children}
    </li>
  );
}

/** All suggested times went by without an answer. Whoever suggested them would go on waiting. */
function Missed({ one, onTimes }: { one: boolean; onTimes: () => void }) {
  return <><br />{one ? "This time has passed." : "These times have passed."} <button className="link" onClick={onTimes} type="button">{one ? "Suggest another time" : "Suggest other times"}</button></>;
}

/** Letters that put terms on the table. */
const SUBMITTED = ["LOI_CORRECTED", "LOI_COUNTERED", "LOI_SUBMITTED"];
const WITH_PRICE = ["LOI_AGREED", ...SUBMITTED];

/** What happened in one sentence, with the price of a letter, and with the time a tour line is about unless a card above it says so. */
function saying({ by, event, ref }: Line, name: string, now: Date, { letter, tour }: About): string {
  const who = by === "me" ? "you" : by === "them" ? name : null;
  const said = systemLine(event!, who, letter ? letter.about : ref);
  if (letter?.price && WITH_PRICE.includes(event!)) return said.replace(/\.$/, `: ${letter.price}.`);
  if (!tour || (event === "TOUR_CONFIRMED" && tourState(tour, now) === "CONFIRMED")) return said;
  const about = tour.startsAt ? [tour.startsAt] : event === "TOUR_PROPOSED" ? tour.slots.map(({ at }) => at) : [];
  if (event === "TOUR_CANCELLED" && !tour.startsAt) return who ? tookBack(who) : said;
  return about.length ? `${said.replace(/\.$/, "")}: ${timesText(about)}` : said;
}
