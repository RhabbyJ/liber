import { budgetText, wishCounts } from "../../lib/home-text";
import type { PreviewFacts } from "../../lib/search-answer";
import { Badges } from "../buyer/badges";
import type { AskedArea } from "../buyer/words";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import { CardPicture, CardWishes } from "./buyer-card";
import card from "./buyer-card.module.css";
import styles from "./preview-card.module.css";
import { SignUpLink } from "./sign-up-link";

/** A buyer for people who may not open profiles yet. */
export function PreviewCard({ asked, href, onAsk, preview: { badges, fit, person, wishes } }: {
  asked?: AskedArea | null;
  /** For guests, the page's own address: the card opens "Create account" and leads back. */
  href?: string;
  /** For sellers: the card says what is missing until they see all of it. For whoever only buys it is no link. */
  onAsk?: () => void;
  preview: PreviewFacts;
}) {
  const name = <>{person.name}<span className="visually-hidden">, {budgetText(wishes)}</span></>;
  return (
    <article className={card.card} data-flat={href || onAsk ? undefined : ""}>
      <CardPicture areas={wishes.areas}><Badges badges={badges} /></CardPicture>
      <div className={card.body}>
        <CardWishes asked={asked} wishes={wishes} />
        {fit && !fit.fits ? <span className={card.fit} data-mild={fit.mild ? "" : undefined}><Icon name={fit.mild ? "minus" : "info"} size={18} />{fit.text}</span> : null}
        <div className={card.person}>
          <Avatar person={person} size={30} />
          {href ? <SignUpLink className={`${card.open} ${card.name}`} href={href} role="seller">{name}</SignUpLink>
            : onAsk ? <button aria-haspopup="dialog" className={`${card.open} ${card.name}`} onClick={onAsk} type="button">{name}</button>
              : <strong className={card.name}>{person.name}</strong>}
        </div>
      </div>
    </article>
  );
}

export function PreviewLine({ preview: { person, wishes } }: { preview: PreviewFacts }) {
  return (
    <div className={styles.line}>
      <Avatar person={person} size={36} />
      <div><strong>{person.name}</strong><span>{budgetText(wishes)}</span><Counts className="meta" parts={wishCounts(wishes)} /></div>
    </div>
  );
}
