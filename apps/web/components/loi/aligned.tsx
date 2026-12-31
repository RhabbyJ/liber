import Link from "next/link";
import { dealWords } from "../../lib/deal-text";
import { date, exactMoney } from "../../lib/format";
import { firstName } from "../../lib/person";
import type { LetterView, ShownVersion } from "../../server/loi/read";
import { Icon } from "../icon";
import { FindableSwitch } from "../profile/findable";
import { Alert } from "../ui/feedback";
import { Counts } from "../ui/fact-list";
import styles from "./aligned.module.css";
import { sellerRows } from "./fields";
import { glanceLine } from "./glance";
import { LetterBody, Money } from "./letter-body";
import { AboutHome } from "./letter-head";
import { LetterLine, LetterLines, LetterPart } from "./letter-parts";
import letterStyles from "./letter.module.css";
import { SellerContact } from "./seller-contact";

/** Both want the same. Nothing is left to do here: the paper, the way to talk, and what usually comes next. */
export function Aligned({ findable, letter, shown }: { findable: boolean | null; letter: LetterView; shown: ShownVersion }) {
  const { conversationId, deal, home, letterId, other, role } = letter;
  const name = firstName(other);
  const isOver = deal.kind === "ended";
  const { link, sentence } = dealWords(deal, role);
  return (
    <div className={letterStyles.desk}>
      <header className={`section ${letterStyles.head}`}>
        {deal.kind === "open" ? null : <Alert action={link ? <Link className="link" href={link.href}>{link.label}</Link> : undefined} tone={isOver ? "info" : "wait"}>{sentence}</Alert>}
        <div className={letterStyles.title}>
          <h1 tabIndex={-1}>Terms aligned</h1>
          <p className="soft">You and {name} agreed on these terms{shown.ended ? ` on ${date(shown.ended.at)}` : ""}. This is not a contract.</p>
        </div>
        <AboutHome home={home} />
        <div className={styles.gist}>
          <strong>{exactMoney(shown.price)}</strong>
          <Counts className="soft" parts={glanceLine(shown.glance)} />
        </div>
      </header>
      <div className={letterStyles.rail}>
        <section aria-label="Your next steps" className="card">
          <div className={styles.actions}>
            <a className={`button block${isOver ? " secondary" : ""}`} download href={`/api/loi/negotiations/${letterId}/pdf`}><Icon name="download" size={20} />Download PDF</a>
            <Link className="button secondary block" href={`/messages/${conversationId}`}>Open chat</Link>
          </div>
          <hr className="divider" />
          <Money letter={letter} shown={shown} />
        </section>
      </div>
      <LetterBody letter={letter} shown={shown}>
        {isOver ? null : (
          <section className={`section ${styles.next}`}>
            <h2>What usually comes next</h2>
            <ol>
              <li>You and {name} choose who prepares the purchase agreement, often an agent or an attorney, and give them this letter.</li>
              <li>You both read the agreement and decide.</li>
              <li>An escrow company then holds the deposit until the closing.</li>
            </ol>
            <p className="fine">LiberDoor does not give legal advice and does not prepare contracts.</p>
            {role === "BUYER" && findable !== null ? (
              <div className={styles.found}>
                <h3>Found your home?</h3>
                <p>While your profile is paused, no new invites come.</p>
                <FindableSwitch on={findable} />
              </div>
            ) : null}
          </section>
        )}
        <Seller letter={letter} />
      </LetterBody>
    </div>
  );
}

/** The letter names the buyer. Whoever prepares the agreement also needs to know who sells, and only the seller can say it. */
function Seller({ letter: { deal, letterId, other, role, seller } }: { letter: LetterView }) {
  const mayChange = role === "SELLER" && deal.kind === "open";
  if (!seller && !mayChange) return null;
  return (
    <LetterPart className={`${styles.seller} ${seller ? "" : styles.ask}`} title="The seller">
      {seller
        ? <LetterLines>{sellerRows(seller).map((row) => <LetterLine key={row.key} row={row} />)}</LetterLines>
        : <p>Whoever prepares the agreement also needs your legal name and a way to reach you.</p>}
      {mayChange ? <SellerContact letterId={letterId} other={firstName(other)} seller={seller} /> : null}
    </LetterPart>
  );
}
