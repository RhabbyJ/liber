import Link from "next/link";
import { exactMoney } from "../../lib/format";
import type { HomeFacts } from "../../lib/home-facts";
import type { LetterList, ListedLetter } from "../../server/loi/list";
import { Badges } from "../buyer/badges";
import { ShowMore } from "../invites/show-more";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import { CompareLetters } from "./compare-letters";
import { glanceLine } from "./glance";
import { AboutHome, HomePicture } from "./letter-head";
import styles from "./letter-list.module.css";
import { Standing } from "./standing";
import { signed, SUM_LABEL } from "./sums";

/** Somebody's letters. A buyer has one per home; a seller sees everything that came in for a home next to each other. `moreHref` is null once no more past ones can be shown. */
export function Letters({ list: { open, past, pastTotal, side }, moreHref }: { list: LetterList; moreHref: string | null }) {
  return (
    <div className={`stack loose ${styles.list}`}>
      {side === "SELLER" ? byHome(open).map(([home, letters]) => <ForHome home={home} key={home.id} letters={letters} />) : open.length ? <Rows letters={open} side={side} /> : null}
      {open.length ? null : <p className="soft">Nothing is open right now.</p>}
      {past.length ? (
        <section className="stack">
          <h2>Past</h2>
          <Rows letters={past} side={side} />
          {pastTotal > past.length ? <ShowMore href={moreHref} label="Show more past letters" of={{ all: pastTotal, shown: past.length }} /> : null}
        </section>
      ) : null}
    </div>
  );
}

/** The home with the most urgent letter comes first. */
function byHome(letters: ListedLetter[]) {
  const homes = new Map<string, [HomeFacts, ListedLetter[]]>();
  for (const letter of letters) homes.set(letter.home.id, [letter.home, [...(homes.get(letter.home.id)?.[1] ?? []), letter]]);
  return [...homes.values()];
}

/** In the order the buyers wrote. Which letter is the best one is for the seller to say. */
function ForHome({ home, letters }: { home: HomeFacts; letters: ListedLetter[] }) {
  const inOrder = [...letters].sort((one, other) => one.since.localeCompare(other.since));
  return (
    <section aria-label={home.name} className="stack">
      <AboutHome as="h2" home={home} />
      {inOrder.length > 1 ? <CompareLetters letters={inOrder} /> : <Rows letters={inOrder} side="SELLER" within />}
    </section>
  );
}

/** `within` the block of a home, whose name stands above. */
function Rows({ letters, side, within = false }: { letters: ListedLetter[]; side: LetterList["side"]; within?: boolean }) {
  return <div className="rows">{letters.map((letter) => <Row key={letter.id} letter={letter} side={side} within={within} />)}</div>;
}

function Row({ letter, side, within }: { letter: ListedLetter; side: LetterList["side"]; within: boolean }) {
  const { badges, beside, cash, glance, home, href, other, price, unproven } = letter;
  const selling = side === "SELLER";
  return (
    <div className={`row ${styles.row}`}>
      <Link className={`row-link ${styles.who}`} href={href}>
        {selling ? <Avatar person={other} size={48} /> : <HomePicture home={home} />}
        <span className="row-text">
          <strong>{selling ? other.name : home.name}</strong>
          {selling ? within ? null : <span className="soft">{home.name}</span> : <span className="soft">{other.name}</span>}
          <Badges badges={badges} />
        </span>
      </Link>
      <div className={styles.terms}>
        <strong>{price === null ? "No price yet" : exactMoney(price)}</strong>
        <Counts className="meta" parts={glanceLine(glance)} />
        {unproven ? <span className="meta">{unproven}</span> : null}
        {cash === null ? null : <span className="meta">{[`${SUM_LABEL[side]} ${signed(cash * 100)}`, ...beside].join(", ")}</span>}
      </div>
      <Standing className={styles.state} letter={letter} />
    </div>
  );
}
