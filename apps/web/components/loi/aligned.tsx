import Link from "next/link";
import { dealWords } from "../../lib/deal-text";
import { countOf, date, exactMoney } from "../../lib/format";
import { firstName } from "../../lib/person";
import type { LetterView, ShownVersion } from "../../server/loi/read";
import { Icon } from "../icon";
import { endText } from "../messaging/next-step";
import { FindableSwitch } from "../profile/findable";
import { Avatar } from "../ui/avatar";
import { Alert } from "../ui/feedback";
import { Counts } from "../ui/fact-list";
import styles from "./aligned.module.css";
import { sellerRows } from "./fields";
import { glanceLine } from "./glance";
import { LetterBody, Money } from "./letter-body";
import { AboutHome } from "./letter-head";
import { LetterLine, LetterLines, LetterPart } from "./letter-parts";
import letterStyles from "./letter.module.css";
import { BackButton, ClosedButton, ContractButton, FellButton, type Saying } from "./outcome-buttons";
import { SellerContact } from "./seller-contact";

type Props = { letter: LetterView; shown: ShownVersion };
/** Agreed terms whose chat has ended without a sale: whatever ended it, this home is not sold with this letter. */
const isStopped = ({ deal }: LetterView) => deal.kind === "ended" && deal.reason !== "SOLD";
const pdfHref = (letterId: string, part = "") => `/api/loi/negotiations/${letterId}/pdf${part}`;

/** The seller is asked for it first of all, beside the letter. */
const needsContact = ({ deal, role, seller, state }: LetterView) => role === "SELLER" && !seller && deal.kind === "open" && state === "aligned";

/** Both want the same. From here on it happens elsewhere: the page says how far they are, what usually comes next, and what each needs for it. */
export function Aligned({ findable, letter, shown }: Props & { findable: boolean | null }) {
  const { deal, home, other, role, state } = letter;
  const name = firstName(other);
  const isOver = isStopped(letter);
  const { link, sentence } = dealWords(deal, role);
  const [title, words] = isOver ? ["No longer going ahead", `You and ${name} had agreed on these terms.`]
    : state === "sold" ? ["Sale closed", role === "BUYER" ? "Congratulations on your new home." : deal.kind === "ended" ? "Congratulations on the sale." : `${name} says so. Mark the home as sold, and it moves to your archive.`]
    : state === "contract" ? ["Under contract", "From now on your contract counts. This LOI stays here for you to look things up."]
    : ["Terms aligned", `You and ${name} want the same. This is not a contract.`];
  return (
    <div className={letterStyles.desk}>
      <header className={`section ${letterStyles.head}`}>
        {deal.kind === "open" || (deal.kind === "ended" && !isOver) ? null : (
          <Alert action={link ? <Link className="link" href={link.href}>{link.label}</Link> : undefined} tone={isOver ? "info" : "wait"}>{deal.kind === "ended" ? endText(deal, role, name) : sentence}</Alert>
        )}
        <div className={letterStyles.title}>
          <h1 tabIndex={-1}>{title}</h1>
          <p className="soft">{words}</p>
        </div>
        <AboutHome home={home} />
        <div className={styles.gist}>
          <strong>{exactMoney(shown.price)}</strong>
          <Counts className="soft" parts={glanceLine(shown.glance)} />
        </div>
      </header>
      <div className={letterStyles.rail}><Stands letter={letter} /></div>
      <LetterBody letter={letter} shown={shown}>
        {isOver ? null : <Next letter={letter} />}
        <Seller letter={letter} />
        <Others letter={letter} />
        {isOver ? null : <Found findable={findable} letter={letter} />}
        {/* An estimate is over when the sale is. */}
        {state === "sold" ? null : (
          <section className={`section ${styles.money}`}>
            <Money letter={letter} shown={shown} />
            {shown.sums.total === null ? null : <a className={`link ${styles.costs}`} download href={pdfHref(letter.letterId, "?part=costs")}>Download this for yourself</a>}
          </section>
        )}
      </LetterBody>
    </div>
  );
}

const STEPS = [{ key: "agreedAt", label: "Terms aligned" }, { key: "contractAt", label: "Contract" }, { key: "saleClosedAt", label: "Sale closed" }] as const;

/** How far they are, and the one thing that comes next. The two of them say so: LiberDoor cannot know. */
function Stands({ letter }: { letter: LetterView }) {
  const { conversationId, deal, home, letterId, other, others, role, state } = letter;
  const outcome = letter.outcome!;
  const name = firstName(other);
  const of: Saying = { home: home.name, letterId, name, others: role === "SELLER" ? others.length : 0, role, state };
  const isGoing = deal.kind !== "ended";
  const chat = <Link className="button ghost" href={`/messages/${conversationId}`}>Open chat</Link>;
  const pdf = (className: string) => <a className={`button block ${className}`} download href={pdfHref(letterId)}><Icon name="download" size={20} />Download PDF</a>;
  /** The one they have come to. */
  const newest = state === "sold" ? 2 : state === "contract" ? 1 : 0;
  return (
    <section aria-label="Where it stands" className="card">
      <ol className={styles.steps}>
        {STEPS.map(({ key, label }, index) => {
          const at = outcome[key];
          const isSkipped = !at && index < newest;
          return (
            <li data-done={at || isSkipped ? "" : undefined} key={key}>
              <span className={styles.tick}>{at || isSkipped ? <Icon name="check" size={16} strokeWidth={2.4} /> : null}</span>
              <span>{label}{at || isSkipped ? null : <span className="visually-hidden">, not yet</span>}</span>
              {at ? <span className="meta">{date(at)}{index && index === newest && outcome.by ? `, said by ${outcome.by === "you" ? "you" : name}` : ""}</span> : null}
            </li>
          );
        })}
      </ol>
      {!isGoing ? <><div className={styles.actions}>{pdf("secondary")}</div><div className={styles.quiet}>{chat}</div></> : (
        <>
          <div className={styles.actions}>
            {needsContact(letter) ? <SellerContact className="button block" letterId={letterId} other={name} seller={null} suggested={letter.suggested} /> : null}
            {(state === "contract" && outcome.closes) || (state === "sold" && role === "SELLER") ? <ClosedButton className="button block" of={of} /> : null}
            {pdf(state === "aligned" && !needsContact(letter) ? "" : "secondary")}
            {state === "aligned" ? <ContractButton className="button secondary block" of={of} /> : null}
            {state === "contract" && !outcome.closes ? <ClosedButton className="button secondary block" of={of} /> : null}
          </div>
          <div className={styles.quiet}>
            {chat}
            {state === "sold" ? null : <FellButton className="button ghost" of={of} />}
            {state === "aligned" ? null : <BackButton className="button ghost" of={of} />}
          </div>
          <p className="fine">Either of you can say how it goes. LiberDoor does not check it.</p>
        </>
      )}
    </section>
  );
}

function Next({ letter: { next, state } }: { letter: LetterView }) {
  if (!next.length) return null;
  return (
    <section className={`section ${styles.next}`}>
      <h2>What usually comes next</h2>
      <ol>{next.map((line) => <li key={line}>{line}</li>)}</ol>
      {state === "contract" ? <p className="fine">These days are counted from this letter. The ones in your contract count.</p> : null}
      <p><strong>Before you send money,</strong> call the escrow company on a number you have looked up yourself. Instructions that come by email or in a chat may be false.</p>
      <p className="fine">LiberDoor does not prepare contracts, hold money or give legal advice.</p>
    </section>
  );
}

/** Nobody else is told that there is an agreement. Whoever made it decides what the others hear, and when. */
function Others({ letter: { others, role } }: { letter: LetterView }) {
  if (!others.length) return null;
  return (
    <section className={`section ${styles.next}`}>
      <h2>{role === "SELLER" ? `${countOf(others.length, "other buyer")} for this home` : `Your ${others.length === 1 ? "other home" : `${others.length} other homes`}`}</h2>
      <p className="soft">Nobody has told {others.length === 1 ? (role === "SELLER" ? "this buyer" : "this seller") : "them"} that you agreed on terms.</p>
      <ul className="rows">
        {others.map(({ about, href, id, person, stands }) => (
          <li className="row" key={id}>
            <Avatar person={person} size={40} />
            <span className="row-text"><strong><Link className="row-link" href={href}>{about}</Link></strong><span className="meta">{role === "BUYER" ? `${firstName(person)}, ` : ""}{stands}</span></span>
            <Icon className={styles.go} name="chevron-right" size={20} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** For a buyer who has a home now: sellers who still find them send invites nobody needs. */
function Found({ findable, letter: { role } }: { findable: boolean | null; letter: LetterView }) {
  if (role !== "BUYER" || findable === null) return null;
  return (
    <section className={`section ${styles.next}`}>
      <h2>Found your home?</h2>
      <p>While your profile is paused, no new invites come.</p>
      <FindableSwitch on={findable} />
    </section>
  );
}

/** The letter names the buyer. Whoever prepares the agreement also needs to know who sells, and only the seller can say it. */
function Seller({ letter }: { letter: LetterView }) {
  const { conversationId, deal, letterId, other, role, seller, state } = letter;
  const mayChange = role === "SELLER" && deal.kind === "open";
  const name = firstName(other);
  if (!seller && (state !== "aligned" || isStopped(letter) || needsContact(letter))) return null;
  return (
    <LetterPart className={`${styles.seller} ${seller ? "" : styles.ask}`} title="The seller">
      {seller ? <LetterLines>{sellerRows(seller).map((row) => <LetterLine key={row.key} row={row} />)}</LetterLines>
        : role === "SELLER" ? <p>You haven&apos;t added your legal name yet. Whoever prepares the agreement needs it.</p>
        : <p>{name} hasn&apos;t added a legal name yet. Whoever prepares the agreement needs it. <Link className="link" href={`/messages/${conversationId}`}>Ask in the chat</Link></p>}
      {mayChange ? <SellerContact letterId={letterId} other={name} seller={seller} suggested={letter.suggested} /> : null}
    </LetterPart>
  );
}
