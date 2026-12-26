import Image from "next/image";
import type { ReactNode } from "react";
import styles from "./add-home.module.css";
import { AddHome } from "./add-home";

/** Where a home begins, beside a picture of one: a seller's first, or another. */
export function HomeStart({ autoFocus, closed, heading: Heading = "h1", next, title }: {
  autoFocus?: boolean;
  /** Why no home can be added now, instead of the box for its address. */
  closed?: ReactNode;
  /** "h2" under a page that has a name already. */
  heading?: "h1" | "h2";
  next?: string;
  title: string;
}) {
  return (
    <div className={styles.start}>
      <div className={styles.words}>
        <Heading>{title}</Heading>
        {closed ? <div>{closed}</div> : (
          <>
            <p className="soft">See which buyers want a home like yours. Only the ones you invite see it.</p>
            <div><AddHome autoFocus={autoFocus} next={next} /></div>
          </>
        )}
      </div>
      <div className={styles.picture}><Image alt="" fetchPriority="high" fill loading="eager" sizes="(max-width: 1007px) 100vw, 560px" src="/images/homes/house-3.webp" style={{ objectFit: "cover" }} /></div>
    </div>
  );
}
