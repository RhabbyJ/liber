"use client";

import { Suspense, use, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useOnline } from "../../lib/online";
import { firstName } from "../../lib/person";
import { needsLogin } from "../../lib/refusals";
import { Shows } from "../shell/shows";
import { Dialog, DialogBody } from "../ui/dialog";
import { Empty, Skeleton } from "../ui/feedback";
import { WayOut } from "../ui/form";
import { lastOf, type Outgoing } from "./arrange";
import type { Brought, Line } from "./chat";
import { BackButton, ChatHead } from "./chat-head";
import { Details } from "./details";
import { isBusy, keepFocus } from "./focus";
import { Foot } from "./foot";
import { endsOf, nextTour, openProposal } from "./next-step";
import { enter } from "./outbox";
import styles from "./pane.module.css";
import { ReportDialog } from "./report-dialog";
import { aboutIn, known, publish, useMessages, without, type ThreadState } from "./state";
import { afterForm, broughtBy, openWith, readThread } from "./sync";
import { ThreadLines } from "./thread-lines";
import { TourCard } from "./tour-card";
import { TourDialog } from "./tour-dialog";
import { useClock } from "./use-clock";
import { goToList, useOpenId } from "./where";

type Props = { first?: Promise<Brought>; id: string };

/**
 * The chat the address names, or a word about where to begin. Every page below /messages shows this part, and `first` is
 * what the page has read for `firstId`; others come from the store or the snapshot route.
 */
export function Pane({ first, firstId }: Pick<Props, "first"> & { firstId?: string }) {
  const id = useOpenId();
  if (!id) return <div className={styles.message}><Empty icon="message" title="Pick a chat">Your messages with buyers and sellers open here.</Empty></div>;
  return (
    <Suspense fallback={<ChatSkeleton />} key={id}>
      <Opening first={id === firstId ? first : undefined} id={id} />
    </Suspense>
  );
}

/**
 * Where the row is known already, its head and the box to write in don't wait for what the page brings. That is decided
 * once, because what waits must go on waiting for the same.
 */
function Opening(props: Props) {
  const { first, id } = props;
  const isKnown = useMessages(({ chats, problems }) => Boolean(chats[id] || problems[id]));
  const [source] = useState(isKnown ? undefined : first);
  return source ? <Arriving {...props} source={source} /> : <OpenChat {...props} />;
}
const Arriving = ({ source, ...props }: Props & { source: Promise<Brought> }) => <OpenChat {...props} brought={use(broughtBy(source))} />;

const NOBODY: Outgoing[] = [];

function OpenChat({ brought, first, id }: Props & { brought?: Brought }) {
  const chat = useMessages((state) => state.chats[id]);
  const outgoing = useMessages((state) => state.outbox[id]) ?? NOBODY;
  const problem = useMessages((state) => state.problems[id]);
  const target = useMessages((state) => (state.target?.id === id ? state.target : null));
  const thread = useMessages((state) => state.threads[id]);
  const visit = useMessages((state) => (state.visit?.id === id ? state.visit : null));
  const seed = useMemo(
    (): ThreadState | undefined => (brought ? { ...brought, kind: brought.chat.state.kind, moderatedAt: brought.chat.moderatedAt } : undefined), [brought],
  );
  const about = useMessages((state) => state.about[id]) ?? (brought ? aboutIn(brought) : undefined);
  const shown = chat ?? brought?.chat;
  const { now, zone } = useClock(shown ? endsOf([shown]) : []);
  const isOnline = useOnline();
  const name = useRef<HTMLHeadingElement>(null);
  const [dialog, setDialog] = useState<"details" | "times" | "tour" | null>(null);
  const [reported, setReported] = useState<Line | null>(null);

  useLayoutEffect(() => {
    enter();
    return openWith(id, first);
  }, [first, id]);

  const view = thread ?? seed;
  const part = visit ?? view;
  const ready = Boolean(shown);
  // Where nothing is typed yet, a screen reader begins with whose chat this is.
  useEffect(() => { if (ready && !isBusy()) name.current?.focus({ preventScroll: true }); }, [ready]);
  // What opened a dialog can be gone when it closes.
  const isAsking = dialog !== null || reported !== null;
  useEffect(() => (isAsking ? keepFocus : undefined), [isAsking]);

  if (problem?.gone || brought === null) {
    return (
      <Alone title="This chat isn't available" action={<button className="button secondary" onClick={goToList} type="button">All messages</button>}>
        It may belong to another account.
      </Alone>
    );
  }
  // Without a network the page says so, and this comes by itself once there is one again.
  const failed = problem && isOnline && !view ? (
    <Alone
      action={needsLogin(problem.code) ? <WayOut code={problem.code} here /> : (
        <button className="button secondary" onClick={() => { publish({ problems: without(known().problems, id) }); void readThread(id).catch(() => undefined); }} type="button">Try again</button>
      )}
      heading={shown ? "h2" : "h1"}
      title="This chat couldn't be loaded"
    >
      {problem.message}
    </Alone>
  ) : null;
  if (!shown) return <ChatSkeleton lines={failed} />;

  const times = () => setDialog("times");
  const theirs = view && lastOf(view.lines, ({ by, event, removed }) => by === "them" && !event && !removed);
  const tours = [nextTour(shown.tours, now), openProposal(shown.tours, now)].filter((tour) => tour !== undefined);
  // It closes with the last of them, and the next one must not open it again.
  if (dialog === "tour" && !tours.length) setDialog(null);
  return (
    <div className={styles.pane} data-chat="">
      {/* All that the page of the invite would say, so its line in the bell is read as well. */}
      {shown.role === "BUYER" ? <Shows pages={[shown.homeHref]} /> : null}
      <div className={styles.chat}>
        <ChatHead
          chat={shown} name={name} now={now} onDetails={() => setDialog("details")} onReport={theirs ? () => setReported(theirs) : undefined} onTimes={times}
          onTour={() => setDialog("tour")} zone={zone}
        />
        {(part || (outgoing.length && !failed)) && target?.ready !== false ? (
          <ThreadLines
            chat={shown} found={target?.seq} goesOn={visit !== null} key={target ? `line-${target.key}` : view ? "all" : "mine"} letters={about?.letters ?? {}} lines={part?.lines ?? []}
            more={part?.more ?? false} now={now} onReport={setReported} onTimes={times} outgoing={visit ? NOBODY : outgoing} tours={about?.tours ?? {}} zone={zone}
          />
        ) : failed ?? <LinesSkeleton />}
        {failed ? null : <Foot chat={shown} now={now} onTimes={times} thread={view} tours={about?.tours ?? {}} zone={zone} />}
      </div>
      <aside aria-label="Details" className={styles.side}><Details chat={shown} now={now} onTimes={times} onTour={() => setDialog("tour")} /></aside>
      <Dialog onClose={() => setDialog(null)} open={dialog === "details"} title="Details">
        <DialogBody><Details chat={shown} now={now} onGo={() => setDialog(null)} onTimes={times} onTour={() => setDialog("tour")} /></DialogBody>
      </Dialog>
      <Dialog onClose={() => setDialog(null)} open={dialog === "tour"} title="Tour">
        <DialogBody>{tours.map((tour) => <TourCard bare chat={shown} key={tour.id} now={now} onTimes={times} tour={tour} />)}</DialogBody>
      </Dialog>
      <TourDialog chat={shown} conversationId={id} onClose={() => setDialog(null)} open={dialog === "times"} />
      <ReportDialog
        blocked={shown.blocked} conversationId={id} messageId={reported?.id ?? ""} name={firstName(shown.person)}
        onClose={() => setReported(null)} onDone={() => void afterForm(id)} open={reported !== null} text={reported?.text ?? ""}
        title={reported?.invite ? "Report this invite" : undefined}
      />
    </div>
  );
}

/** A word in place of the chat. Where nobody's name stands above it, it is the title of the page. */
function Alone({ action, children, heading = "h1", title }: { action?: ReactNode; children: ReactNode; heading?: "h1" | "h2"; title: string }) {
  return <div className={styles.message}><Empty actions={action} heading={heading} title={title}>{children}</Empty></div>;
}

function LinesSkeleton() {
  return (
    <div aria-busy="true" className={styles.loading} role="status">
      <span className="visually-hidden">Loading messages</span>
      <Skeleton height={36} radius={18} width="38%" />
      <Skeleton height={58} radius={18} width="56%" />
      <Skeleton height={36} radius={18} width="30%" />
      <Skeleton height={80} radius={18} width="62%" />
    </div>
  );
}

export function ChatSkeleton({ lines }: { lines?: ReactNode }) {
  return (
    <div className={styles.pane}>
      <div className={styles.chat}>
        <div className={styles.loadingHead}><BackButton /><Skeleton height={40} radius="50%" width={40} /><Skeleton height={18} width={140} /></div>
        {lines ?? <LinesSkeleton />}
      </div>
    </div>
  );
}
