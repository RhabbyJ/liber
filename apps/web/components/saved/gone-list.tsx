"use client";

import { useMemo } from "react";
import { number } from "../../lib/format";
import { firstName } from "../../lib/person";
import type { GoneBuyer } from "../../server/buyers/saved";
import { markBuyer, useMarks } from "../buyer/marks";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { PanelLink } from "../ui/panel-link";
import styles from "./gone-list.module.css";
import { sameNames } from "./same-names";
import { useRefocus } from "./use-refocus";

type From = "HIDDEN" | "SAVED" | "VIEWED";
/** Whom one is still dealing with, then those one wrote something about. */
const rank = ({ note, open }: GoneBuyer) => (open ? 0 : note ? 1 : 2);

/** People on a list who are not looking now. There is little to do about them, so they stay closed unless nobody else is there. */
export function GoneList({ alone, buyers, from }: { alone: boolean; buyers: GoneBuyer[]; from: From }) {
  const sorted = useMemo(() => [...buyers].sort((one, other) => rank(one) - rank(other)), [buyers]);
  const { list } = useRefocus<HTMLUListElement>(useMemo(() => sorted.map(({ id }) => id), [sorted]));
  const twice = useMemo(() => sameNames(sorted.map(({ person }) => person)), [sorted]);
  if (!sorted.length) return null;
  return (
    <details className={styles.gone} open={alone}>
      <summary>{number(sorted.length)} {sorted.length === 1 ? "isn't" : "aren't"} looking right now<Icon name="chevron-down" size={20} /></summary>
      <p className="soft">They are back on this list as soon as they look again{from === "SAVED" ? ", and a notification tells you" : ""}.</p>
      <ul {...list} className="rows">{sorted.map((buyer) => <GoneRow buyer={buyer} coded={twice.has(buyer.person.name)} from={from} key={buyer.id} />)}</ul>
    </details>
  );
}

/** The name, one's own note, and a way to take them off the list. Not off the viewed ones: that they were opened stays true. */
function GoneRow({ buyer, coded, from }: { buyer: GoneBuyer; coded: boolean; from: From }) {
  const { id, note, open, person } = useMarks(buyer.id, buyer);
  const name = firstName(person);
  return (
    <li className="row" data-id={id}>
      <Avatar person={person} size={48} />
      <div className="row-text">
        <strong>
          {open ? <PanelLink className="row-link" href={`/buyers/${id}`}>{person.name}</PanelLink> : person.name}
          {coded ? <> <span className="fine">{person.code}</span></> : null}
        </strong>
        {open ? <span className="meta">Something is still open between you</span> : null}
        {note ? <span className="soft">{note}</span> : null}
      </div>
      {from === "VIEWED" ? null : (
        <button
          aria-label={from === "SAVED" ? `Remove ${name} from Saved` : `Show ${name} again`}
          className="button secondary sm"
          onClick={() => markBuyer({ hidden: from === "HIDDEN", id, name, saved: from === "SAVED" }, "NONE")}
          type="button"
        >
          {from === "SAVED" ? "Remove" : "Show again"}
        </button>
      )}
    </li>
  );
}
