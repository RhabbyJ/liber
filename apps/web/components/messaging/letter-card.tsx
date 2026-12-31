import Link from "next/link";
import { endTime, exactMoney } from "../../lib/format";
import { firstName } from "../../lib/person";
import { Icon } from "../icon";
import { Counts } from "../ui/fact-list";
import type { Chat } from "./chat";
import styles from "./letter-card.module.css";

/** A letter of intent somebody can answer, as a document that was passed on: what it comes to, and until when. */
export function LetterCard({ chat: { letter, person }, counter }: { chat: Chat; counter: boolean }) {
  const { deadline, facts, held, href, price, turn } = letter!;
  const name = firstName(person);
  const isMine = (held?.by ?? turn) === "you";
  return (
    <Link className={styles.card} href={href}>
      <span className="meta"><span className="visually-hidden">{isMine ? `${name}: ` : "You: "}</span>{counter ? "Counter" : "Letter of intent (LOI)"}</span>
      <strong>{price ? exactMoney(price) : "No price"}</strong>
      <Counts className="soft" parts={facts} />
      <span className={styles.foot}>
        <span className="meta">{held ? `On hold, runs out ${endTime(held.until)}` : isMine ? `Reply by ${endTime(deadline!)}` : `Waiting for ${name} until ${endTime(deadline!)}`}</span>
        <span className={styles.open}>Open<Icon name="chevron-right" size={18} /></span>
      </span>
    </Link>
  );
}
