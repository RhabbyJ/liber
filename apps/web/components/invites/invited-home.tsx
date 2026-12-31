import type { ReactNode } from "react";
import { date } from "../../lib/format";
import type { HomeFacts } from "../../lib/home-facts";
import { featureNames, homeCounts, homeFactList, priceText, TEST_HOME } from "../../lib/home-text";
import { Gallery } from "../home/gallery";
import { HomeMap } from "../home/home-map";
import { Where } from "../home/where";
import { Icon } from "../icon";
import { FactList, Stats } from "../ui/fact-list";
import { Beside } from "./beside";
import styles from "./invited-home.module.css";
import { LongText } from "./long-text";
import { PriceMove } from "./price-move";

/** A home the way an invited buyer sees it: photos, price, facts, description. Also the seller's own preview. */
export function InvitedHome({ aside, children, heading: Heading = "h2", home, jump, photos = true, verified = false }: {
  /** The invite itself: beside the home where there is room, right under the price where there is not. */
  aside?: ReactNode;
  /** What comes before the description, each a <section className="section">. */
  children?: ReactNode;
  /** "h1" where the home is the page. */
  heading?: "h1" | "h2";
  home: HomeFacts;
  /** A link to `children`, for where `aside` stands between them and the price. */
  jump?: ReactNode;
  /** False once the listing itself may not be seen any more. */
  photos?: boolean;
  /** LiberDoor has checked who owns it. */
  verified?: boolean;
}) {
  const Part = Heading === "h1" ? "h2" : "h3";
  const features = featureNames(home.features);
  return (
    <article className={styles.room}>
      <div className={styles.home} data-aside={aside ? "" : undefined}>
        {/* One photo over the whole width would lose its roof and its garden. It stands beside the invite. */}
        {photos ? <div className={styles.gallery} data-single={home.photos.length > 1 ? undefined : ""}><Gallery home={home} /></div> : null}
        <header className={`section ${styles.head}`}>
          <div className={styles.first}>
            <div>
              <p className={styles.price}>{priceText(home)}</p>
              <PriceMove home={home} />
              <Heading className={styles.address}><Where home={home} /></Heading>
            </div>
            <Stats parts={homeCounts(home)} />
          </div>
          {home.isTest ? <p className="meta">{TEST_HOME}</p> : verified ? <p><span className="mark"><Icon name="verified" size={18} />Ownership verified</span></p> : null}
          {jump ? <p className={styles.jump}>{jump}</p> : null}
        </header>
        {aside ? <Beside className={styles.aside}>{aside}</Beside> : null}
        <div className={styles.body}>
          {children}
          {home.description ? <section className="section"><Part>About this home</Part><LongText text={home.description} /></section> : null}
          <section className={`section ${styles.whole}`}>
            <div className="spread"><Part>Facts</Part>{home.updatedAt ? <span className="meta">Updated {date(home.updatedAt)}</span> : null}</div>
            <FactList facts={homeFactList(home)} />
          </section>
          {features.length ? (
            <section className={`section ${styles.whole}`}>
              <Part>Features</Part>
              <ul className={styles.features}>{features.map((feature) => <li key={feature}><Icon name="check" size={20} />{feature}</li>)}</ul>
            </section>
          ) : null}
          {home.address && (home.at || photos) ? <section className={`section ${styles.whole}`}><Part>Location</Part><HomeMap home={home} /></section> : null}
        </div>
      </div>
    </article>
  );
}
