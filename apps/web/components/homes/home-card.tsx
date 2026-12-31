import Link from "next/link";
import { foundText, homeCounts, placeText, priceText, TEST_HOME } from "../../lib/home-text";
import { agreedText, buyersHref, homeHref, nextStep, statusText } from "../../lib/property-steps";
import type { SellerStatus } from "../../server/authz";
import { deleteHome } from "../../server/homes/actions";
import type { OwnHome } from "../../server/homes/list";
import { HomePhotoView } from "../home/photo";
import { ConfirmButton } from "../ui/confirm-button";
import { Status } from "../ui/feedback";
import { Counts } from "../ui/fact-list";
import { BringBack } from "./bring-back";
import styles from "./home-card.module.css";
import { HomeMenu } from "./home-menu";
import { Talks } from "./talks";

/** Whoever is on hold can look, and nothing else. */
export const stepOf = ({ facts, missing, status, talks }: OwnHome, access: SellerStatus | null) =>
  (access === "SUSPENDED" ? null : nextStep({ agreed: talks?.agreed, asks: talks?.asks, homeId: facts.id, missing, search: access === "APPROVED", status, yourTurn: talks?.yourTurn }));

/** A home as its seller sees it in the list: where it stands, in words, and the one thing to do next. */
export function HomeCard({ access, home, isFirst = false, priority = false, testing }: {
  access: SellerStatus | null;
  home: OwnHome;
  /** Its next step is the main button of the page. */
  isFirst?: boolean;
  /** The first ones are on the screen at once. */
  priority?: boolean;
  testing: boolean;
}) {
  const { buyers, facts, missing, status, talks, version } = home;
  const isOpen = access !== "SUSPENDED";
  const step = stepOf(home, access);
  const found = buyers === null ? null : foundText(facts, { close: 0, exact: buyers });
  const agreed = status.kind === "READY" && talks ? agreedText(talks.agreed) : null;
  const { text, tone } = statusText(status);
  const others = isOpen ? missing.filter((part) => !step?.href.endsWith(`#${part}`)) : [];
  return (
    <article className={styles.card} data-id={facts.id}>
      <div className={styles.photo}><HomePhotoView home={facts} photo={facts.photos[0]} priority={priority} sizes="(max-width: 679px) 100vw, (max-width: 1007px) 50vw, 404px" /></div>
      <div className={styles.text}>
        <div className={styles.facts}>
          <strong className={styles.price}>{priceText(facts)}</strong>
          <Counts className="soft" parts={homeCounts(facts)} />
          <h2 className={styles.name}><Link className="row-link" href={homeHref(facts.id)}>{facts.name}</Link></h2>
          {facts.address === null ? null : <span className="soft">{placeText(facts)}</span>}
          {facts.isTest ? <span className="meta">{TEST_HOME}</span> : null}
        </div>
        {status.kind === "ARCHIVED" ? status.sold ? <p className={`${styles.standing} ${styles.status}`}><Status tone="good">{text}</Status></p> : null : (
          <div className={styles.standing}>
            <p className={styles.status}>
              <Status tone={tone}>{agreed ?? text}</Status>
              {found === null || agreed ? null : step?.href === buyersHref(facts.id) ? <span>{found}</span> : <Link className="link" href={buyersHref(facts.id)}>{found}</Link>}
            </p>
            {status.kind === "REJECTED" && status.reason ? <p className={styles.reason}>{status.reason}</p> : null}
            {talks ? <Talks homeId={facts.id} talks={talks} /> : null}
            {others.length ? (
              <p className={styles.links}>
                {others.map((part) => <Link className="link" href={homeHref(facts.id, part)} key={part}>{part === "price" ? "Add the price" : "Add photos"}</Link>)}
              </p>
            ) : null}
          </div>
        )}
      </div>
      <div className={styles.end}>
        {!isOpen ? null : status.kind === "ARCHIVED" ? (
          <div className={styles.archived}>
            <BringBack className="button secondary" homeId={facts.id} sold={status.sold} />
            {status.deletable ? (
              <ConfirmButton action={deleteHome} className="button ghost" confirm="Delete" fields={{ homeId: facts.id }} label="Delete" title={`Delete ${facts.name}?`}>
                <p>The home, its photos and its papers are deleted for good.</p>
              </ConfirmButton>
            ) : null}
          </div>
        ) : (
          <>
            <div className={styles.menu}><HomeMenu findBuyers={agreed !== null && access === "APPROVED"} name={facts.name} target={{ homeId: facts.id, version }} test={testing && status.kind !== "READY"} /></div>
            {step ? <Link className={`button${isFirst ? "" : " secondary"} ${styles.step}`} href={step.href}>{step.label}<span className="visually-hidden"> for {facts.name}</span></Link> : null}
          </>
        )}
      </div>
    </article>
  );
}
