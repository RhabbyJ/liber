import type { ReactNode } from "react";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { budgetText, wishCounts } from "../../lib/home-text";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import styles from "./buyer-line.module.css";

/** A buyer in one block: who, how much, what, where. The same one in lists, beside a form and above a conversation. */
export function BuyerLine({ buyer, children, size = 48 }: {
  buyer: Pick<BuyerFacts, "person" | "wishes">;
  /** The last line. */
  children: ReactNode;
  size?: number;
}) {
  const { wishes } = buyer;
  return (
    <div className={styles.line}>
      <Avatar person={buyer.person} size={size} />
      <div className={styles.text}>
        <strong>{buyer.person.name}</strong>
        <span className={styles.budget}>{budgetText(wishes)}</span>
        <Counts className="soft" parts={wishCounts(wishes)} />
        {children}
      </div>
    </div>
  );
}
