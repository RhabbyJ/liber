"use client";

import { INVITE_HOURS, inviteText, OPENINGS } from "@liber/validators";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import type { ActionResult } from "../../lib/action-result";
import { endTime } from "../../lib/format";
import { leftText, noneLeftText } from "../../lib/invite-next";
import { firstName } from "../../lib/person";
import { plansFrom } from "../../lib/plans-link";
import { homeHref } from "../../lib/property-steps";
import { inviteBuyer, readNewInvite } from "../../server/invites/actions";
import type { HomeChoice, NewInvite } from "../../server/invites/compose";
import { rememberHome } from "../buyer/last-home";
import { call } from "../ui/call";
import { Alert } from "../ui/feedback";
import { ActionForm, Refusal, useFormPending } from "../ui/form";
import { useInOverlay } from "../ui/overlay";
import { useNow } from "../ui/time";
import { useDraft } from "./draft";
import { firstHome } from "./first-home";
import { HomeChoices } from "./home-choices";
import styles from "./invite-form.module.css";
import { PreviewCard, PreviewDialog } from "./invite-preview";
import { MANUAL_ONLY } from "./words";
import { WordsBox, type Draft } from "./words-box";

type Refused = Extract<ActionResult<never>, { ok: false }>;

const NOTHING: Draft = { note: "", opening: OPENINGS[0].value };

/** One seller writes to one buyer about one home. */
export function InviteForm({ invite }: { invite: NewInvite }) {
  const router = useRouter();
  const inOverlay = useInOverlay();
  // Once it is sent, the page stays as it was until it is gone. Otherwise the next home would move up, ready for a second press.
  const [sent, setSent] = useState<NewInvite | null>(null);
  const [again, setAgain] = useState<{ now: NewInvite; was: NewInvite } | null>(null);
  const { buyer, homes, idCheck, idVerified, limit, seller } = sent ?? (again?.was === invite ? again.now : invite);
  // The address knows best: on the way back the page can be one that began with another home.
  const asked = useSearchParams().get("home");
  const [{ chosen: chosenId, missing }, setHome] = useState(() => firstHome(invite, asked));
  const [looking, setLooking] = useState(false);
  const { draft, forget, write } = useDraft<Draft>(`invite:${seller.code}:${buyer.id}`, NOTHING);
  const [railLine, barLine] = [useId(), useId()];

  const name = firstName(buyer.person);
  // Null when it was offered from another window in the meantime: the next one is for the person to choose, not for the page.
  const chosen = homes.find(({ free, home }) => free && home.id === chosenId) ?? null;
  const preview = chosen ? { home: chosen.home, idVerified, lines: chosen.lines, message: inviteText({ ...draft, name }), seller } : null;
  const until = useNoneLeft(limit);
  const line = until ? `None left until ${endTime(until)}` : !chosen ? "Choose a home first."
    : idCheck ? `Verify your ID before your first invite${idCheck.price ? `, for ${idCheck.price} once` : ""}. What you wrote stays here.`
    : leftText({ ...limit, left: limit.left || 1 });
  const ready = Boolean(chosen && !until);
  /** More room is what helps then, not a button that cannot be pressed. */
  const plans = until && limit.days > 1 ? plansFrom(`/seller/invite/${buyer.id}${chosenId ? `?home=${chosenId}` : ""}`) : null;
  const verify = idCheck && ready ? verifyHref(buyer.id, chosenId) : null;

  // The buyer's page that comes after the form may stand on another home. Sent or not, it goes on with the one chosen here.
  useEffect(() => () => {
    const address = new URL(location.href);
    if (!chosenId || address.pathname !== `/buyers/${buyer.id}`) return;
    address.searchParams.set("home", chosenId);
    history.replaceState(null, "", address);
  }, [buyer.id, chosenId]);

  /** The words are sent, also when somebody has closed the form or gone on in the meantime. `onSuccess` is for who is still here. */
  const action: typeof inviteBuyer = async (before, form) => {
    const answer = await inviteBuyer(before, form);
    if (answer.ok) forget();
    return answer;
  };

  /** Once it is sent. */
  function goOn(href: string) {
    setSent(invite);
    if (inOverlay) router.back(); else router.replace(href);
  }

  /** After a refusal the homes and the limit are not what they were. They are read by themselves: a refresh is not for overlays, see lib/fresh-page.ts. */
  async function readAgain({ code }: Refused) {
    const answer = await call(readNewInvite, { buyerProfileId: buyer.id });
    if (!answer.ok || !answer.data) return;
    // The home could still be offered when the button was pressed. So the invite has arrived, and only its answer got lost.
    const before = code === "UNANSWERED" ? answer.data.homes.find(({ home }) => home.id === chosenId)?.before : null;
    if (before && before.state.kind !== "ended") {
      forget();
      goOn(`/messages/${before.conversationId}`);
    } else setAgain({ now: answer.data, was: invite });
  }

  function choose(id: string) {
    setHome({ chosen: id, missing });
    // In the address too, so that a reload and coming back start with the same home.
    const address = new URL(location.href);
    address.searchParams.set("home", id);
    history.replaceState(null, "", address);
    rememberHome(id);
  }

  return (
    <ActionForm
      action={action}
      className="stack"
      fields={{ buyerProfileId: buyer.id }}
      onSuccess={({ link }) => goOn(link!.href)}
      refused={(refusal) => <Refusing buyerId={buyer.id} home={homes.find(({ home }) => home.id === chosenId)} onRefused={readAgain} refusal={refusal} />}
    >
      {until ? <Alert tone="wait">{noneLeftText(limit)}</Alert> : null}
      <div className="split">
        <div className="stack loose">
          <HomeChoices buyerId={buyer.id} chosen={chosen?.home.id ?? null} homes={homes} missing={missing} name={name} onChoose={choose} />
          <WordsBox draft={draft} last={chosen?.words ?? null} name={name} onDraft={write} />
        </div>
        <div className={`rail ${styles.rail}`}>
          {preview ? (
            <div className={styles.preview}>
              <h2>What {name} gets</h2>
              <PreviewCard {...preview} />
              <button aria-haspopup="dialog" className="button ghost" onClick={() => setLooking(true)} type="button">See the whole page</button>
            </div>
          ) : null}
          <div className={styles.send}>
            <p className="meta" id={railLine}>{line}</p>
            <Send lineId={railLine} plans={plans} ready={ready} sent={Boolean(sent)} verify={verify} />
          </div>
          <p className={`meta ${styles.hours}`}>{name} has {INVITE_HOURS} hours to reply.</p>
          <p className="fine">{MANUAL_ONLY}</p>
        </div>
      </div>
      <div className={`action-bar ${styles.bar}`}>
        <p className="meta" id={barLine}>{line}</p>
        {preview ? <button aria-haspopup="dialog" className="button secondary" onClick={() => setLooking(true)} type="button">Preview</button> : null}
        <Send lineId={barLine} plans={plans} ready={ready} sent={Boolean(sent)} verify={verify} />
      </div>
      {preview ? <PreviewDialog {...preview} name={name} onClose={() => setLooking(false)} open={looking} /> : null}
    </ActionForm>
  );
}

/** When the next invite is possible, or null while one is left. The time can come while the page is open. */
function useNoneLeft({ nextAt }: NewInvite["limit"]) {
  const now = useNow();
  return nextAt && new Date(nextAt) > now ? nextAt : null;
}

const verifyHref = (buyerId: string, homeId: string | null | undefined) => `/account/identity?next=${encodeURIComponent(`/seller/invite/${buyerId}${homeId ? `?home=${homeId}` : ""}`)}`;

/** `plans`: where there is room for more, once none is left. `verify`: where to go instead, for whoever has to show their ID first. The draft is kept until they are back. */
function Send({ lineId, plans, ready, sent, verify }: { lineId: string; plans: string | null; ready: boolean; sent: boolean; verify: string | null }) {
  const busy = useFormPending() || sent;
  if (plans && !sent) return <a aria-describedby={lineId} className="button block" href={plans}>See plans</a>;
  // A whole new page: from an overlay the check would open behind the form.
  if (verify) return <a aria-describedby={lineId} className="button block" href={verify}>Verify my ID</a>;
  return (
    <button aria-describedby={lineId} aria-disabled={busy || undefined} className="button block" data-busy={busy ? "" : undefined} disabled={!ready || sent} type="submit">Send invite</button>
  );
}

/** At the top, beside the homes it is mostly about. Whoever pressed the button further down is taken there. */
function Refusing({ buyerId, home, onRefused, refusal }: { buyerId: string; home: HomeChoice | undefined; onRefused: (refusal: Refused) => void; refusal: Refused }) {
  const ref = useRef<HTMLDivElement>(null);
  const pending = useFormPending();
  const onRefusedRef = useRef(onRefused);
  useEffect(() => { onRefusedRef.current = onRefused; });
  useEffect(() => { ref.current?.scrollIntoView({ block: "center" }); }, [refusal]);
  const aboutWords = Boolean(refusal.errors?.note);
  // Only once the form is free again. React would hold it until this second answer is there as well, and nothing could close it.
  useEffect(() => { if (!pending && !aboutWords) onRefusedRef.current(refusal); }, [aboutWords, pending, refusal]);
  // Both are said where they belong: beside the button, and under the message.
  if (refusal.code === "NONE_LEFT" || aboutWords) return null;
  const [href, words] = refusal.code === "HOME_NOT_READY" && home ? [homeHref(home.home.id, "ownership"), "See this home"]
    : refusal.code === "ID_CHECK" ? [verifyHref(buyerId, home?.home.id), "Verify my ID"]
    : refusal.code === "DUPLICATE" && home?.before && home.before.state.kind !== "ended" ? [`/messages/${home.before.conversationId}`, "Open chat"] : [];
  return <div ref={ref}><Refusal action={href ? <Link className="link" href={href}>{words}</Link> : null} refusal={refusal} /></div>;
}
