import type { CaseList } from "@liber/validators";
import Link from "next/link";
import { number } from "../../lib/format";
import type { DeskCase } from "../../server/admin/desk";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { Status } from "../ui/feedback";
import styles from "./desk-list.module.css";
import { KindStrip } from "./kind-strip";
import { Waited } from "./waited";

const LISTS: { label: string; list: Exclude<CaseList, "all"> }[] = [
  { label: "Sellers", list: "sellers" }, { label: "Homes", list: "homes" }, { label: "Documents", list: "documents" }, { label: "Profiles", list: "profiles" },
  { label: "Reports", list: "reports" },
];

/** What kinds of decisions wait, and how many of each. Nothing to choose while there is only one kind. */
export function DeskFilter({ counts, current }: { counts: Record<CaseList, number>; current: CaseList }) {
  const lists = LISTS.filter(({ list }) => counts[list]);
  if (lists.length < 2) return null;
  return (
    <KindStrip className={styles.filter} current={current}>
      <nav aria-label="Kind" className="segments">
        <Link aria-current={current === "all" ? "page" : undefined} href="/admin" scroll={false}>All</Link>
        {lists.map(({ label, list }) => (
          <Link aria-current={current === list ? "page" : undefined} href={`/admin?show=${list}`} key={list} scroll={false}>
            {label}<span className={styles.count}>{number(counts[list])}</span>
          </Link>
        ))}
      </nav>
    </KindStrip>
  );
}

/** One row for each decision. It opens the case, and after deciding the next one opens. */
export function DeskList({ cases }: { cases: DeskCase[] }) {
  return (
    <ul className="rows">
      {cases.map(({ detail, home, href, id, kind, person, since, title, urgent, what }) => (
        <li className={`row ${styles.case}`} key={`${kind}${id}`}>
          {!home ? <Avatar person={person} size={56} />
            : <span className={styles.photo}>{home.photos.length ? <HomePhotoView home={home} photo={home.photos[0]} sizes="56px" /> : <Icon name="home" size={24} />}</span>}
          <div className="row-text">
            <strong className={styles.line}><Link className="row-link" href={href}>{title}</Link></strong>
            <span className={styles.line}>{what}</span>
            {detail ? <span className={`meta ${styles.line}`}>{detail}</span> : null}
          </div>
          <div className={styles.end}>
            <span className="meta"><span className="visually-hidden">Waiting for </span><Waited since={since} /></span>
            {urgent ? <Status tone="bad">Urgent</Status> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}
