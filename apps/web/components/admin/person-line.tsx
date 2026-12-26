import Link from "next/link";
import type { ReactNode } from "react";
import { knownText } from "../../lib/admin-text";
import type { Known } from "../../server/admin/known";
import type { AccountPerson } from "../../server/admin/names";
import { Avatar } from "../ui/avatar";
import { Status } from "../ui/feedback";
import styles from "./person-line.module.css";

/** Somebody on a page of the admins: their whole name, which leads to everything about them, one line more, and what speaks against them. */
export function PersonLine({ children, known, person, size = 40 }: { children?: ReactNode; known?: Known; person: AccountPerson; size?: number }) {
  const against = known && knownText(known);
  return (
    <div className={styles.line}>
      <Avatar person={person} size={size} />
      <div>
        <Link className={styles.name} href={person.href}>{person.name}</Link>
        {children ? <span className="meta">{children}</span> : null}
        {against ? <Status tone="wait">{against}</Status> : null}
      </div>
    </div>
  );
}
