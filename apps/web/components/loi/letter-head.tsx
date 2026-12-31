import { countOf, date, dateTime, dayKey, endTime, exactMoney, zonedClock } from "../../lib/format";
import type { HomeFacts } from "../../lib/home-facts";
import { placeText, TEST_HOME } from "../../lib/home-text";
import { firstName } from "../../lib/person";
import type { LetterView, ShownVersion } from "../../server/loi/read";
import { Badges } from "../buyer/badges";
import { HomePhotoView } from "../home/photo";
import { endText } from "../messaging/next-step";
import { Counts } from "../ui/fact-list";
import { Ago } from "../ui/time";
import { toAsking } from "./fields";
import { glanceLine } from "./glance";
import { fateOf } from "./history";
import { versionOf } from "./letter-body";
import { LetterLine, LetterLines, LetterPart } from "./letter-parts";
import styles from "./letter.module.css";

/** Whose letter it is and when it came, what it comes to, the home it is about, and what is new in it. */
export function LetterHead({ letter, shown }: { letter: LetterView; shown: ShownVersion }) {
  const { badges, deal, home, other, unproven, versions } = letter;
  const { against, by, counter, deadline, ended, glance, number, parts, price, sentAt } = shown;
  const rows = parts.flatMap((part) => part.rows);
  const { was } = rows.find(({ key }) => key === "price") ?? {};
  const changed = rows.filter((row) => row.changed);
  const before = versions[number - 2];
  const fell = letter.state === "fell" && number === versions.length ? letter.outcome : null;
  const replaced = before?.ended?.how === "REPLACED" ? before.sentAt : null;
  const Sum = fell ? "h2" : "h1";
  return (
    <header className={`section ${styles.head}`}>
      {fell ? (
        <div className={styles.title}>
          <h1 tabIndex={-1}>Fell through</h1>
          <p className="soft">{fell.by === "you" ? "You" : firstName(other)} said so on {date(fell.fellThroughAt!)}. You had both agreed on these terms on {date(fell.agreedAt)}.</p>
          {deal.kind === "ended" ? <p>{endText(deal, letter.role, firstName(other))}</p> : null}
        </div>
      ) : null}
      <div className={styles.title}>
        <p className="soft">
          {by === "you" ? `Your ${counter ? "counter" : "letter of intent (LOI)"}` : <>{counter ? "Counter" : "Letter of intent (LOI)"} from {other.name}</>},{" "}
          <Ago at={sentAt} className={styles.when} sentence /><span className={styles.paper}>{dateTime(sentAt)}</span>
        </p>
        <Sum className={styles.sum} tabIndex={fell ? undefined : -1}><span className="visually-hidden">Price </span>{exactMoney(price)}{was ? <span className={styles.before}>was {was}</span> : null}</Sum>
        <Counts className="soft" parts={glanceLine(glance)} />
        {letter.role === "SELLER" && home.price ? <p>{toAsking(price, home.price, { at: "Your asking price", to: "your asking price" })}</p> : null}
        {replaced ? <p className="meta">This replaces the version from {dayKey(replaced) === dayKey(sentAt) ? zonedClock(replaced) : dateTime(replaced)}.</p> : null}
        <Badges badges={badges} dates />
        {unproven ? <p>{unproven}. You can ask {firstName(other)} for it.</p> : null}
      </div>
      <AboutHome home={home} />
      <p className={styles.paper}>
        Version {number} of {versions.length}{ended ? `, ${fateOf(shown, firstName(other))}` : `. It can be answered until ${endTime(deadline)}`}. This letter is not an offer, a contract or a signature.
      </p>
      {!against ? null : !changed.length ? <p>The same terms as before.</p> : was && changed.length === 1 ? <p>Only the price is different from {versionOf(letter, against, by)}.</p> : (
        // The whole letter follows below, with these lines among the others: here they only stand together.
        <LetterPart className={styles.changes} title={`${countOf(changed.length, "change")} to ${versionOf(letter, against, by)}`}>
          <LetterLines>{changed.map((row) => <LetterLine key={row.key} row={{ ...row, changed: false }} />)}</LetterLines>
        </LetterPart>
      )}
    </header>
  );
}

export const HomePicture = ({ home }: { home: HomeFacts }) => <span className={styles.photo}><HomePhotoView home={home} label={false} photo={home.photos[0]} sizes="72px" /></span>;

/** `as` a heading where everything below it is about this home. */
export function AboutHome({ as: Name = "strong", home }: { as?: "h2" | "strong"; home: HomeFacts }) {
  return (
    <div className={styles.home}>
      <HomePicture home={home} />
      <span>
        <Name>{home.name}{home.address ? <span className={styles.paper}>, {placeText(home)}</span> : null}</Name>
        <span className="meta">{home.price ? `Asking price ${exactMoney(home.price)}` : "No asking price"}{home.isTest ? `, ${TEST_HOME.toLowerCase()}` : ""}</span>
      </span>
    </div>
  );
}
