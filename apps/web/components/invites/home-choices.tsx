"use client";

import Link from "next/link";
import { useId, useState } from "react";
import type { DealState } from "../../lib/deal-text";
import { countOf } from "../../lib/format";
import { agreedText } from "../../lib/property-steps";
import type { HomeChoice } from "../../server/invites/compose";
import { beforeText, notReadyText, notStated } from "../buyer/invite-offer";
import { HomeLine } from "../home/home-line";
import { matchHeadline } from "../home/match-list";
import { TimeLeft } from "../ui/time";
import { FitGlance } from "./fit-glance";
import styles from "./home-choices.module.css";

/** More than this many are behind a press, so that the message is in sight. */
const SHOWN = 4;

/** Where a home is changed, with the way back to this invite. */
const editHref = (homeId: string, buyerId: string, part: string) => (
  `/seller/properties/${homeId}/edit?next=${encodeURIComponent(`/seller/invite/${buyerId}?home=${homeId}`)}#${part}`);

type About = { buyerId: string; name: string };

/**
 * Which home the invite is for. The chosen one says how it fits; the ones that cannot be offered now say why, and where to
 * change that. `missing` is the one the seller came for, when it is one of those.
 */
export function HomeChoices({ buyerId, chosen, homes, missing, name, onChoose }: About & {
  chosen: string | null;
  homes: HomeChoice[];
  missing: HomeChoice | "gone" | null;
  onChoose: (id: string) => void;
}) {
  const titleId = useId();
  const [all, setAll] = useState(false);
  const free = homes.filter((one) => one.free);
  // Only while it is the chosen one. After it was offered from another window the next one is there to be chosen.
  const alone = free.length === 1 && !missing && free[0]!.home.id === chosen;
  // One hidden home would not save any room.
  const many = free.length > SHOWN + 1;
  // The chosen one is always there, also when the page began with one from further down.
  const shown = all || !many ? free : free.filter(({ home }, index) => index < SHOWN || home.id === chosen);
  return (
    <section className={styles.homes}>
      <h2 id={titleId}>{alone ? "Your home" : "Which home?"}</h2>
      {missing === "gone" ? <p>The home you wanted to offer isn&apos;t one of your homes anymore.</p>
        : missing ? <NotNow buyerId={buyerId} homes={[missing]} name={name} /> : null}
      <div aria-labelledby={titleId} className="rows" role={alone ? "group" : "radiogroup"}>
        {shown.map((one) => <Free alone={alone} buyerId={buyerId} checked={one.home.id === chosen} choice={one} key={one.home.id} name={name} onChoose={onChoose} />)}
      </div>
      {many ? <button aria-expanded={all} className="button ghost" onClick={() => setAll(!all)} type="button">{all ? "Show fewer homes" : `Show all ${free.length} homes`}</button> : null}
      <Others buyerId={buyerId} homes={homes.filter((one) => !one.free && (missing === "gone" || one.home.id !== missing?.home.id))} name={name} />
    </section>
  );
}

function Free({ alone, buyerId, checked, choice: { agreed, before, home, lines }, name, onChoose }: About & { alone: boolean; checked: boolean; choice: HomeChoice; onChoose: (id: string) => void }) {
  return (
    <div className={styles.choice}>
      <label className="row">
        <input checked={checked} className={alone ? "visually-hidden" : undefined} name="homeId" onChange={() => onChoose(home.id)} type="radio" value={home.id} />
        <HomeLine home={home}>{before?.state.kind === "ended" ? <span className="meta">{beforeText(before.state, name)}</span> : null}</HomeLine>
        <span className={styles.fit}>{matchHeadline(lines)}</span>
      </label>
      {checked ? <div className={styles.about}>{agreed.length ? <p>{agreedText(agreed)}. <Link className="link" href={agreed[0]!.href}>See LOI</Link></p> : null}<FitGlance lines={lines} name={name} /><Better buyerId={buyerId} home={home} missing={notStated(lines)} /></div> : null}
    </div>
  );
}

/** What would make a reply more likely. Never in the way of sending. */
function Better({ buyerId, home, missing }: { buyerId: string; home: HomeChoice["home"]; missing: string }) {
  const tip = !home.price && !home.photos.length ? { action: "Add them", part: "price", text: "No price and no photos yet. Buyers reply more often when they can see both." }
    : !home.photos.length ? { action: "Add photos", part: "photos", text: "No photos yet. Buyers reply more often when they can see the home." }
      : !home.price ? { action: "Add a price", part: "price", text: "No price yet. Buyers reply more often when they know it." }
        : missing ? { action: "Add what's missing", part: "details", text: `You haven't stated the ${missing} of this home.` } : null;
  return tip ? <p className="soft">{tip.text} <Link className="link" href={editHref(home.id, buyerId, tip.part)}>{tip.action}</Link></p> : null;
}

/** The homes nobody can choose take one line, as long as there is another one to choose. */
function Others({ buyerId, homes, name }: About & { homes: HomeChoice[] }) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (!homes.length) return null;
  const [first, ...rest] = homes;
  return (
    <>
      <p className="soft">
        {first!.home.name}{rest.length ? ` and ${countOf(rest.length, "other home", "other homes")}` : ""} can&apos;t be offered to {name} now.{" "}
        <button aria-controls={open ? listId : undefined} aria-expanded={open} className="link" onClick={() => setOpen(!open)} type="button">{open ? "Hide" : "See why"}</button>
      </p>
      {open ? <div id={listId}><NotNow buyerId={buyerId} homes={homes} name={name} /></div> : null}
    </>
  );
}

/** Why each of these cannot be offered, and the one thing to do about it. */
export function NotNow({ buyerId, homes, name }: About & { homes: HomeChoice[] }) {
  return (
    <div className="rows">
      {homes.map(({ before, home, status }) => {
        const open = before && before.state.kind !== "ended" ? before : null;
        const { action, text } = notReadyText(status, name);
        return (
          <div className={`row ${styles.not}`} key={home.id}>
            <HomeLine home={home}><span className="meta">{open ? <Already name={name} state={open.state} /> : text}</span></HomeLine>
            {open
              ? <Link className="button secondary sm" href={`/messages/${open.conversationId}`}>Open chat</Link>
              : action ? <Link className="button secondary sm" href={editHref(home.id, buyerId, status?.kind === "NEEDS_DETAILS" ? "details" : "ownership")}>{action}</Link> : null}
          </div>
        );
      })}
    </div>
  );
}

function Already({ name, state }: { name: string; state: DealState }) {
  switch (state.kind) {
    case "waiting": return <>Waiting for {name}&apos;s reply, <TimeLeft until={state.replyBy} /></>;
    case "open": return <>You and {name} are talking about this home.</>;
    default: return <>Your invite for this home is on hold.</>;
  }
}
