"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { countOf } from "../../lib/format";
import type { ComparedInvite } from "../../server/invites/compare";
import { useHomeNotes } from "../buyer/notes";
import { HomeLine } from "../home/home-line";
import { matchHeadline } from "../home/match-list";
import { HomePhotoView } from "../home/photo";
import { CompareTable } from "../saved/compare-table";
import { idsIn, MOST_COMPARED } from "../saved/saved-address";
import { Alert, Empty } from "../ui/feedback";
import { Popover } from "../ui/popover";
import styles from "./compare-homes.module.css";
import { homeRows } from "./compare-rows";

type Props = { invites: ComparedInvite[] };

/** Which of them are side by side stands in the address, for the table and the button above it alike. Without it, the first ones. */
function useChosen(invites: ComparedInvite[]) {
  const asked = idsIn(useSearchParams().get("ids")).slice(0, MOST_COMPARED);
  const found = asked.flatMap((id) => invites.find((invite) => invite.id === id) ?? []);
  return {
    choose: (chosen: ComparedInvite[]) => history.replaceState(null, "", `/buyer/invites/compare?ids=${chosen.map(({ id }) => id).join()}`),
    gone: asked.length - found.length,
    shown: found.length ? found : invites.slice(0, MOST_COMPARED),
  };
}

const hrefOf = ({ id }: ComparedInvite) => `/buyer/invites/${id}`;

/** Two to four invited homes side by side. */
export function CompareHomes({ invites }: Props) {
  const { choose, gone, shown } = useChosen(invites);
  const noteNow = useHomeNotes();
  if (invites.length < 2) {
    return (
      <Empty actions={<Link className="button" href="/buyer/invites">See your invites</Link>} icon="home" title="Nothing to compare">
        {invites.length ? "Only one of your invites is open right now." : "None of your invites is open right now."}
      </Empty>
    );
  }
  return (
    <div className="stack">
      {gone ? <Alert tone="wait">{countOf(gone, "home")} you chose {gone === 1 ? "isn't" : "aren't"} available anymore.</Alert> : null}
      <CompareTable
        caption="The homes you're invited to see"
        columns={shown.map((invite) => {
          const { chat, home, id } = invite;
          return {
            action: chat
              ? <Link aria-label={`Open chat about ${home.name}`} className="button secondary sm" href={`/messages/${chat}`}>Open chat</Link>
              : <Link aria-label={`See invite for ${home.name}`} className="button secondary sm" href={hrefOf(invite)}>See invite</Link>,
            href: hrefOf(invite),
            id,
            name: home.name,
            // Its name above leads to the same page, so the keyboard passes by.
            photo: (
              <Link aria-label={`Photo of ${home.name}`} className={styles.photo} href={hrefOf(invite)} tabIndex={-1}>
                <HomePhotoView home={home} photo={home.photos[0]} sizes={`(max-width: 767px) ${shown.length > 1 ? 45 : 90}vw, 360px`} />
              </Link>
            ),
          };
        })}
        onTakeOut={invites.length > 2 ? (id) => choose(shown.filter((invite) => invite.id !== id)) : undefined}
        rows={homeRows(shown.map((invite) => ({ ...invite, note: noteNow(invite.id, invite.note) })))}
        sum={shown.some(({ fit }) => fit.length) ? { cells: shown.map(({ fit }) => ({ text: matchHeadline(fit) || "Open to any home" })), differs: true, key: "fit", label: "How it fits you" } : undefined}
      />
    </div>
  );
}

/** Which homes are compared. With two there is nothing to choose. */
export function ChooseHomes({ invites }: Props) {
  const { choose, shown } = useChosen(invites);
  if (invites.length < 3) return null;
  return (
    <Popover align="end" className={`menu ${styles.homes}`} label="Homes to compare" trigger={(props) => <button {...props} className="button secondary">Choose homes</button>}>
      {() => (
        <>
          {invites.length > MOST_COMPARED ? <p className="meta">Up to four</p> : null}
          {invites.map((invite) => {
            const isShown = shown.includes(invite);
            return (
              <label className="menu-item" key={invite.id}>
                <input
                  checked={isShown}
                  // One more would be too many, and without the last one there is no page.
                  disabled={isShown ? shown.length < 2 : shown.length >= MOST_COMPARED}
                  onChange={() => choose(isShown ? shown.filter((one) => one !== invite) : [...shown, invite])}
                  type="checkbox"
                />
                <HomeLine home={invite.home} />
              </label>
            );
          })}
        </>
      )}
    </Popover>
  );
}
