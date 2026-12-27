import { budgetText, wishCounts } from "../../lib/home-text";
import type { PreviewFacts } from "../../lib/search-answer";
import { Badges } from "../buyer/badges";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { Counts } from "../ui/fact-list";
import { CardPicture, CardWishes } from "./buyer-card";
import card from "./buyer-card.module.css";
import styles from "./preview-card.module.css";
import { SignUpLink } from "./sign-up-link";

/** A buyer for people who may not open profiles yet. With `href`, the page's own address, a guest's card opens "Create account" and leads back. */
export function PreviewCard({ href, preview: { badges, fit, person, wishes } }: { href?: string; preview: PreviewFacts }) {
  return (
    <article className={card.card} data-flat={href ? undefined : ""}>
      <CardPicture areas={wishes.areas}><Badges badges={badges} /></CardPicture>
      <div className={card.body}>
        <CardWishes wishes={wishes} />
        {fit && !fit.fits ? <span className={card.fit} data-mild={fit.mild ? "" : undefined}><Icon name={fit.mild ? "minus" : "info"} size={18} />{fit.text}</span> : null}
        <div className={card.person}>
          <Avatar person={person} size={30} />
          {href ? (
            <SignUpLink className={`${card.open} ${card.name}`} href={href} role="seller">{person.name}<span className="visually-hidden">, {budgetText(wishes)}</span></SignUpLink>
          ) : <strong className={card.name}>{person.name}</strong>}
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
