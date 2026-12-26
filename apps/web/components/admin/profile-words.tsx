import type { ProfileChange } from "../../lib/admin-profile";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { wishList } from "../../lib/home-text";
import { FactList } from "../ui/fact-list";
import styles from "./profile-words.module.css";

/** What a buyer profile says, the text first. What was changed since it was hidden or reported stands as it was and as it is now. */
export function ProfileWords({ changes, facts }: { changes: ProfileChange[]; facts: BuyerFacts }) {
  const isSame = (key: string) => !changes.some((one) => one.key === key);
  const wishes = wishList(facts).filter(({ key }) => isSame(key));
  return (
    <>
      {facts.bio && isSame("bio") ? <p className={styles.text}>{facts.bio}</p> : null}
      {changes.length ? (
        <div className={styles.changes}>
          {changes.map(({ before, key, label, now }) => (
            <div key={key}>
              <h3>{label}</h3>
              <dl>
                <div><dt>Before</dt><dd className={styles.before}>{before || "Nothing"}</dd></div>
                <div><dt>Now</dt><dd>{now || "Nothing"}</dd></div>
              </dl>
            </div>
          ))}
        </div>
      ) : null}
      {wishes.length ? <FactList facts={wishes} /> : null}
    </>
  );
}
