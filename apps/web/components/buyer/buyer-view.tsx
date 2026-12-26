import type { ReactNode } from "react";
import type { BuyerFacts } from "../../lib/buyer-facts";
import { listOf, money, moneyRange } from "../../lib/format";
import { featureNames, homeTypesText, wishCounts, wishList, type Fact } from "../../lib/home-text";
import type { MatchKey } from "../../lib/match";
import { firstName } from "../../lib/person";
import { Icon } from "../icon";
import { Avatar } from "../ui/avatar";
import { FactList, Stats } from "../ui/fact-list";
import { Badges } from "./badges";
import styles from "./buyer-view.module.css";
import { activeText, checksOf, downPaymentText, titleOf } from "./words";

/** The parts of the view: the steps in which a buyer fills them in. */
export type BuyerPart = "about" | "areas" | "features" | "home" | "money";

/**
 * A buyer as sellers see them: the body of the buyer's page, and the preview in the buyer's own profile. It copes with
 * a profile that is only half filled in, and works in server and in client components.
 */
export function BuyerView({ away = false, buyer, children, className, edit = {}, end, level = 2, looksFor, mine }: {
  /** They paused. Somebody who is still talking with them reads that instead of when they were last here. */
  away?: boolean;
  buyer: BuyerFacts;
  /** More sections between the top and the wishes, for the buyer's page. */
  children?: ReactNode;
  className?: string;
  /** For the buyer's own profile: what stands at the right of a part, an Edit button for example. */
  edit?: Partial<Record<BuyerPart, ReactNode>>;
  /** What comes last, for the buyer's page. */
  end?: ReactNode;
  /** The level of the budget line among the page's headings. 1 only on the buyer's page. */
  level?: 1 | 2;
  /** In the place of everything they look for: the buyer's page compares with a home and shows only the rest. */
  looksFor?: ReactNode;
  /** What somebody has done with them or missed: more lines under the name. */
  mine?: ReactNode;
}) {
  const { badges, bio, person, wishes } = buyer;
  const Title = `h${level}` as const;
  const name = firstName(person);
  const facts = Object.fromEntries(wishList(buyer).map((fact) => [fact.key, fact]));
  const paying = [facts.financing, facts.down && { ...facts.down, value: downPaymentText(buyer) }, facts.timeline].filter((fact): fact is Fact => Boolean(fact));

  return (
    <div className={className}>
      <section className="section">
        <div className={styles.top}>
          <div className={styles.person}>
            <Avatar person={person} size={64} />
            <div className={styles.who}>
              {/* The code tells one Maya R. from another. Nobody mixes up themselves. */}
              <div><strong>{person.name}</strong>{edit.about ? null : <span className="fine">{person.code}</span>}</div>
              <span className="meta">{away ? "Not looking right now" : activeText(buyer.activeAt)}</span>
              {mine}
            </div>
            {badges.length ? <div className={styles.badges}><Badges badges={badges} dates financing={buyer.financing} /></div> : null}
          </div>
          <div className={styles.wants}>
            <div>
              <div className={styles.beside}>
                <Title className={styles.budget} id={titleOf(buyer.id)}><span className="visually-hidden">{person.name}, </span>{moneyRange(wishes.budgetMin, wishes.budgetMax, money) || "Budget not set"}</Title>
                {edit.money}
              </div>
              <p className={styles.want}><Icon name="home" size={18} />{homeTypesText(wishes.homeTypes)}</p>
              <div className={styles.beside}>
                <p className={styles.want}><Icon name="map-pin" size={18} />{wishes.areas.length ? listOf(wishes.areas.map((area) => area.name), "or") : "Places not set"}</p>
                {edit.areas}
              </div>
            </div>
            <Stats parts={wishCounts(wishes)} />
          </div>
        </div>
      </section>

      {children}

      {looksFor ?? <LooksFor buyer={buyer} edit={edit} level={level} />}

      <Part edit={edit.money} level={level} title={facts.timeline ? "Money and timing" : "Money"}>
        {paying.length ? <div className={styles.paying}><FactList facts={paying} /></div> : null}
        <ul className={styles.checks}>
          {checksOf(buyer).map(({ key, text, title, verified }) => (
            <li data-verified={verified ? "" : undefined} key={key}>
              <Icon name={verified ? "verified" : "shield"} size={20} /><strong>{title}</strong><p>{text}</p>
            </li>
          ))}
        </ul>
      </Part>

      {bio || edit.about ? (
        <Part edit={edit.about} level={level} title={`About ${name}`}>
          {bio ? <p className={styles.words}>{bio}</p> : <p className="soft">{name} hasn&apos;t written anything yet.</p>}
        </Part>
      ) : null}

      {end}
    </div>
  );
}

const ABOUT_THE_HOME: MatchKey[] = ["type", "beds", "baths", "size", "lot", "year", "condition"];

/** What they look for, every fact once: budget and places stand at the top of the page, and what is `named` somewhere else already is left out. */
export function LooksFor({ buyer, edit = {}, level, named = [] }: { buyer: BuyerFacts; edit?: Partial<Record<BuyerPart, ReactNode>>; level: 1 | 2; named?: MatchKey[] }) {
  const { person, wishes } = buyer;
  const places = wishes.areas.length;
  const rest = (key: MatchKey) => !named.includes(key);
  const home = wishList(buyer).filter(({ key }) => ABOUT_THE_HOME.some((one) => one === key && rest(one)) && (key !== "type" || wishes.homeTypes.length));
  const mustHaves = rest("must") ? featureNames(wishes.mustHaves) : [];
  const niceToHaves = rest("nice") ? featureNames(wishes.niceToHaves) : [];
  if (named.length && !home.length && !mustHaves.length && !niceToHaves.length) return null;
  return (
    <Part edit={edit.home} level={level} title={`What ${named.length ? "else " : ""}${firstName(person)} looks for`}>
      {home.length ? <FactList facts={home} /> : named.length ? null : <p className="soft">Open to any home{places ? ` in ${places > 1 ? "these places" : "this place"}` : ""}.</p>}
      {mustHaves.length || edit.features ? <Features edit={edit.features} level={level} names={mustHaves} title="Must have" /> : null}
      {niceToHaves.length ? <Features level={level} names={niceToHaves} nice title="Nice to have" /> : null}
    </Part>
  );
}

/** One part of the page: its heading, what belongs to it at the right, and the content. */
export function Part({ children, edit, level, title }: { children: ReactNode; edit?: ReactNode; level: 1 | 2; title: string }) {
  const Heading = `h${(level + 1) as 2 | 3}` as const;
  return (
    <section className="section">
      <div className={styles.line}><Heading className={styles.title}>{title}</Heading>{edit}</div>
      {children}
    </section>
  );
}

function Features({ edit, level, names, nice = false, title }: { edit?: ReactNode; level: 1 | 2; names: string[]; nice?: boolean; title: string }) {
  const Heading = `h${(level + 2) as 3 | 4}` as const;
  return (
    <div className="stack tight">
      <div className={styles.line}><Heading className={styles.group}>{title}</Heading>{edit}</div>
      {names.length ? (
        <ul className={styles.features} data-tone={nice ? "nice" : undefined}>
          {names.map((name) => <li key={name}><Icon name={nice ? "star" : "check"} size={18} />{name}</li>)}
        </ul>
      ) : <p className="soft">Nothing chosen.</p>}
    </div>
  );
}
