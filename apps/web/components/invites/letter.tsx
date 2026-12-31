import type { ReactNode } from "react";
import type { Person } from "../../lib/person";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import styles from "./letter.module.css";

/** Who an invite is from. `children`: when it came. */
export function From({ children, idVerified, person }: { children: ReactNode; idVerified: boolean; person: Person }) {
  return (
    <div className={styles.from}>
      <Avatar person={person} size={44} />
      <div>
        <strong>{person.name}</strong> <span className="fine">{person.code}</span>
        <p className="meta">{children}</p>
        {idVerified ? <p className="mark"><Icon name="verified" size={18} />ID verified</p> : null}
      </div>
    </div>
  );
}

/** What a person wrote, with their line breaks. */
export function Words({ children }: { children: ReactNode }) {
  return <p className={styles.words}>{children}</p>;
}
