import Link from "next/link";
import { date, exactMoney, inSentence, listOf, zonedClock } from "../../lib/format";
import { firstName } from "../../lib/person";
import type { LetterView, VersionLine } from "../../server/loi/read";
import { LetterPart } from "./letter-parts";
import styles from "./letter.module.css";

/** Every version, the newest first: who sent it, what was new in it, and what became of it. Each one can be opened. */
export function History({ letter: { letterId, other, versions }, shown }: { letter: LetterView; shown: number }) {
  if (versions.length < 2) return null;
  const newest = versions.length;
  return (
    <LetterPart className={styles.history} title="History">
      <ol className={styles.versions}>
        {[...versions].reverse().map((version) => (
          <li aria-current={version.number === shown ? "true" : undefined} className={styles.version} key={version.number}>
            <span>
              {version.number === shown ? <strong>Version {version.number}</strong> : (
                <Link className="link row-link" href={`/negotiations/${letterId}${version.number === newest ? "" : `?version=${version.number}`}`} prefetch={false} scroll>Version {version.number}</Link>
              )}
              <span className="meta">{version.by === "you" ? "You" : firstName(other)}, {date(version.sentAt)}, {zonedClock(version.sentAt)}</span>
            </span>
            <span>
              <strong>{exactMoney(version.price)}</strong>
              <span className="meta">{version.changed === null ? "First letter" : version.changed.length ? `Changed ${listOf(version.changed)}` : "Same terms"}</span>
              {endOf(version) ? <span className="meta">{endOf(version)}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </LetterPart>
  );
}

/** A counter shows in the next version. Everything else that ends one is worth a word. */
function endOf({ ended, number }: VersionLine) {
  switch (ended?.how) {
    case "AGREED": return `Agreed on ${date(ended.at)}`;
    case "DECLINED": return `Declined on ${date(ended.at)}`;
    case "EXPIRED": return `No answer by ${date(ended.at)}`;
    case "FELL": return `Fell through on ${date(ended.at)}`;
    case "REPLACED": return `Replaced by version ${number + 1}`;
    case "STOPPED": return `Ended on ${date(ended.at)}`;
    case "WITHDRAWN": return `Withdrawn on ${date(ended.at)}`;
    default: return null;
  }
}

/** What became of a version that stands alone, in the middle of a sentence. `name` is the other person. */
export const fateOf = (version: VersionLine, name: string) => (version.ended?.how === "ANSWERED"
  ? `answered by ${version.by === "you" ? `${name}'s` : "your"} counter on ${date(version.ended.at)}`
  : inSentence(endOf(version) ?? "Not answered yet"));
