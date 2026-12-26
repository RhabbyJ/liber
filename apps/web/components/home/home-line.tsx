import type { ReactNode } from "react";
import type { HomeFacts } from "../../lib/home-facts";
import { homeCounts, priceText, TEST_HOME } from "../../lib/home-text";
import { Counts } from "../ui/fact-list";
import styles from "./home-line.module.css";
import { HomePhotoView } from "./photo";

/** A home in one block: picture, price, counts, address. The same one in lists, pickers, invites and conversations. */
export function HomeLine({ children, home }: {
  /** Another line under the address. */
  children?: ReactNode;
  home: Pick<HomeFacts, "baths" | "beds" | "city" | "id" | "isPast" | "isTest" | "lotSize" | "name" | "photos" | "price" | "squareFeet" | "type">;
}) {
  return (
    <div className={styles.line}>
      <span className={styles.photo}><HomePhotoView home={home} label={false} photo={home.photos[0]} sizes="72px" /></span>
      <div className={styles.text}>
        <strong>{priceText(home)}</strong>
        <Counts className="soft" parts={homeCounts(home)} />
        <span className={styles.address}>{home.name}</span>
        {home.isTest ? <span className="meta">{TEST_HOME}</span> : null}
        {children}
      </div>
    </div>
  );
}
