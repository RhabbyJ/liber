import Link from "next/link";
import type { ReactNode } from "react";
import type { HomeFacts } from "../../lib/home-facts";
import { homeCounts, priceText, TEST_HOME } from "../../lib/home-text";
import { worstFirst, type MatchLine } from "../../lib/match";
import type { Person } from "../../lib/person";
import { matchHeadline } from "../home/match-list";
import { HomePhotoView } from "../home/photo";
import { Where } from "../home/where";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import { Status } from "../ui/feedback";
import { FitMarks } from "./fit-marks";
import { PriceMove } from "./price-move";
import styles from "./received-card.module.css";

/** An invite the way it waits in the buyer's list. The seller's preview is this same card, so it cannot promise anything else. */
export function ReceivedCard({ children, first = false, fit, fresh, home, href, message, person }: {
  /** Until when they can reply. */
  children?: ReactNode;
  /** The top one: its photo is loaded first. */
  first?: boolean;
  /** How the home compares with the buyer's wishes. */
  fit: MatchLine[];
  /** Not opened yet. */
  fresh: boolean;
  home: Pick<HomeFacts, "address" | "baths" | "beds" | "city" | "id" | "isTest" | "lotSize" | "name" | "photos" | "price" | "priceAtInvite" | "squareFeet" | "state" | "type" | "zip">;
  /** Leave out in the preview, where there is nothing to open. */
  href?: string;
  message: string;
  person: Person;
}) {
  const fits = matchHeadline(fit);
  const missed = worstFirst(fit).filter(({ result }) => result === "misses");
  return (
    <div className={styles.room}>
      <article className={styles.card} data-opens={href ? "" : undefined}>
        <div className={styles.photo}><HomePhotoView home={home} photo={home.photos[0]} priority={first} sizes="(max-width: 767px) 100vw, 340px" /></div>
        <div className={styles.text}>
          <div>
            <p className={styles.price}>{priceText(home)}{fresh ? <Status tone="good">New</Status> : null}</p>
            <PriceMove home={home} />
            <Counts parts={homeCounts(home)} />
            <h3 className={styles.address}>{href ? <Link className={styles.link} href={href}><Where home={home} /></Link> : <Where home={home} />}</h3>
            {fits ? <p className={styles.fits}>{fits}</p> : null}
            {missed.length ? <FitMarks label="Where this home doesn't fit your wishes" lines={missed} /> : null}
            {home.isTest ? <p className="meta">{TEST_HOME}</p> : null}
          </div>
          <p className={styles.message}>{message}</p>
          <div className={styles.foot}><span className={styles.from}><Avatar person={person} size={32} />{person.name}</span>{children}</div>
        </div>
      </article>
    </div>
  );
}
