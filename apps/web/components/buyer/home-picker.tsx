"use client";

import { dealWords } from "../../lib/deal-text";
import { priceText } from "../../lib/home-text";
import type { PageHome } from "../../server/buyers/buyer-page";
import { HomeLine } from "../home/home-line";
import { matchHeadline } from "../home/match-list";
import { HomePhotoView } from "../home/photo";
import { Icon } from "../icon";
import { Popover } from "../ui/popover";
import { useCurrentPage } from "./current-page";
import styles from "./home-picker.module.css";
import { openDeals } from "./invite-offer";

/** Which of my homes? With only one there is nothing to choose: it just stands there. */
export function HomePicker() {
  const { choose, home, page: { deals, homes } } = useCurrentPage();
  if (!home) return null;
  const chosen = (
    <>
      <span className={styles.photo}><HomePhotoView home={home.facts} label={false} photo={home.facts.photos[0]} sizes="64px" /></span>
      <span className={styles.text}><strong>{home.facts.name}</strong><span className="soft">{priceText(home.facts)}</span></span>
    </>
  );
  if (homes.length === 1) return <div className={styles.only}>{chosen}</div>;

  /** What matters about a home before choosing it: something is open already, it cannot invite yet, or how it fits. */
  const aboutIt = ({ facts, lines, ready }: PageHome) => {
    const open = openDeals(deals).find(({ homeId }) => homeId === facts.id);
    if (open) return dealWords(open.state, "SELLER").label;
    return ready ? matchHeadline(lines) : "Not ready for invites";
  };
  return (
    <Popover
      align="end"
      className={`menu ${styles.homes}`}
      label="Which home?"
      role="menu"
      trigger={(props) => (
        <button {...props} aria-label={`${home.facts.name}. Choose another home`} className={styles.chosen}>
          {chosen}<Icon name="chevron-down" size={20} />
        </button>
      )}
    >
      {(close) => homes.map((one) => (
        <button
          aria-current={one === home || undefined}
          className={`menu-item ${styles.home}`}
          key={one.facts.id}
          onClick={() => { choose(one.facts.id); close(); }}
          role="menuitem"
          type="button"
        >
          <HomeLine home={one.facts}><span className="meta">{aboutIt(one)}</span></HomeLine>
          {one === home ? <Icon name="check" size={20} /> : null}
        </button>
      ))}
    </Popover>
  );
}
