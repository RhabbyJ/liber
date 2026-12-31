import { BADGES, DEAL_ENDINGS, labelOf, PROFILE_HIDINGS, saysOurMistake, SELLER_HOLDS, SELLER_REJECTIONS } from "@liber/validators";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { DecideButton } from "../../../../components/admin/decide-button";
import { PressButton } from "../../../../components/admin/press-button";
import { ProfileWords } from "../../../../components/admin/profile-words";
import { badgeEndings, reasonsFrom } from "../../../../components/admin/reasons";
import { HomeLine } from "../../../../components/home/home-line";
import { Icon } from "../../../../components/icon";
import { ConfirmButton } from "../../../../components/ui/confirm-button";
import { Counts } from "../../../../components/ui/fact-list";
import { Status } from "../../../../components/ui/feedback";
import { Ago } from "../../../../components/ui/time";
import { hideText, holdText, resumeText, shownText } from "../../../../lib/admin-text";
import { countOf, money } from "../../../../lib/format";
import { badgeUntil } from "../../../../lib/home-text";
import { firstName } from "../../../../lib/person";
import { statusText } from "../../../../lib/property-steps";
import { approveSeller, endBadge, endDeal, hideProfile, rejectSeller, showProfile, suspendSeller } from "../../../../server/admin/actions";
import type { AboutReport, PersonPage, Step } from "../../../../server/admin/person";
import styles from "./person.module.css";

type Tone = "bad" | "good" | "wait";
type Words = { text: string; tone?: Tone };
/** What holds now, who decided it and when, the words the person reads, and what it would mean to end it. */
function State({ means, step, text, tone }: Words & { means?: string; step?: Step }) {
  return (
    <div>
      <p className="cluster"><Status tone={tone}>{text}</Status>{step?.by && step.at ? <span className="meta">by {step.by}, <Ago at={step.at} sentence /></span> : null}</p>
      {step?.reason ? <p className="soft">{step.reason}</p> : null}
      {means ? <p className="soft">{means}</p> : null}
    </div>
  );
}

function Part({ actions, children, title }: { actions?: ReactNode; children: ReactNode; title: string }) {
  return (
    <section className="section">
      <div className="spread"><h2>{title}</h2>{actions ? <div className="cluster">{actions}</div> : null}</div>
      {children}
    </section>
  );
}

const More = ({ count }: { count: number }) => (count ? <p className="soft">And {count} more.</p> : null);

const ACCESS: Record<NonNullable<PersonPage["seller"]>["access"]["status"], Words> = {
  APPROVED: { text: "Can invite buyers", tone: "good" }, PENDING: { text: "No verified home yet" }, REJECTED: { text: "Rejected", tone: "bad" },
  SUSPENDED: { text: "On hold", tone: "bad" },
};

type Seller = NonNullable<PersonPage["seller"]>;

/** Whether they may sell. What waits for us was either asked for again, or taken back by one of us, and is a hold until it is decided. */
function accessText({ access, since }: Seller, suspended: boolean): Words & { step?: Step } {
  if (suspended) return { text: "Can't sell while the account is suspended" };
  if (access.status !== "PENDING") return { ...ACCESS[access.status], step: access };
  if (saysOurMistake(access.reason)) return { step: access, text: "On hold", tone: "wait" };
  return since ? { text: "Waiting for approval", tone: "wait" } : ACCESS.PENDING;
}

/** What somebody sells, and whether they may look for buyers. A request that waits is decided in the bar below the page. */
export function SellerPart({ active, hasId, person, seller, suspended }: { active: boolean; hasId: boolean; person: PersonPage["person"]; seller: Seller; suspended: boolean }) {
  const { access, homes, invites, seen, since, twins, unfinished } = seller;
  const [name, fields] = [firstName(person), { seen, userId: person.id }];
  const actions = !active || since ? null : access.status === "PENDING" ? (
    <ConfirmButton action={approveSeller} className="button ghost sm" confirm="Give access" danger={false} fields={fields} label="Give access without a verified home" title={`Give ${person.name} access?`}>
      <p>Nobody has checked that {name} has a home to sell{hasId ? "" : ", or who they are"}. {name} will see every buyer&apos;s whole page right away.</p>
    </ConfirmButton>
  ) : access.status === "APPROVED" ? (
    <DecideButton action={suspendSeller} className="button secondary sm" confirm="Put on hold" fields={fields} label="Put on hold" reader={`${name} reads this.`} reasons={reasonsFrom(SELLER_HOLDS)} title="Put the seller access on hold">
      {name} can&apos;t look at buyers or invite them until you give the access back. What was approved by mistake waits for a decision again.{holdText(unfinished)}
    </DecideButton>
  ) : (
    <>
      {access.status === "REJECTED" ? (
        <DecideButton action={rejectSeller} className="button ghost sm" confirm="Save" danger={false} fields={fields} first={access.reason} label="Change reason" reader={`${name} reads this.`} reasons={reasonsFrom(SELLER_REJECTIONS)} title="Change the reason" />
      ) : null}
      <PressButton action={approveSeller} className="button secondary sm" fields={fields}>{access.status === "REJECTED" ? "Approve after all" : "Give access back"}</PressButton>
    </>
  );
  const means = !actions || access.status === "APPROVED" || access.status === "PENDING" ? undefined
    : access.status === "REJECTED" ? `Approving lets ${name} look for buyers.` : `With the access back ${name} can look for buyers again.${resumeText(unfinished)}`;
  // Somebody who was rejected and asked again: that was the last time, not now.
  const again = access.status === "PENDING" && !saysOurMistake(access.reason) && access.reason;
  const isHeld = suspended || access.status === "SUSPENDED" || saysOurMistake(access.reason);
  return (
    <Part actions={actions} title="Seller">
      <State means={means} {...accessText(seller, suspended)} />
      {again ? <p className="soft">Rejected before{access.at ? <>, <Ago at={access.at} sentence /></> : null}: {access.reason}</p> : null}
      {twins.length ? (
        <p className="soft">
          {twins.length === 1 ? "Another account has" : "Other accounts have"} the same name:{" "}
          {twins.map(({ email, href }, index) => <Fragment key={href}>{index ? ", " : ""}<Link className="link" href={href}>{email}</Link></Fragment>)}
        </p>
      ) : null}
      {invites.sent ? <Counts className="soft" parts={[`${countOf(invites.sent, "invite")} sent`, `${invites.answered} answered`]} /> : null}
      {homes.list.length ? (
        <ul className="rows">
          {homes.list.map(({ facts, href, status }) => {
            const { text, tone } = isHeld && status.kind === "READY" ? { text: "On hold" } as Words : statusText(status);
            return <li key={facts.id}><Link className={`row ${styles.home}`} href={href}><HomeLine home={facts} /><Status tone={tone}>{text}</Status></Link></li>;
          })}
        </ul>
      ) : <p className="soft">No homes yet.</p>}
      <More count={homes.more} />
    </Part>
  );
}

type Buyer = NonNullable<PersonPage["buyer"]>;
const PROFILE: Record<Buyer["status"], Words> = { ACTIVE: { text: "Published", tone: "good" }, DRAFT: { text: "Not published yet" }, PAUSED: { text: "Paused" } };
const PAPER: Record<Buyer["papers"]["list"][number]["status"], Words> = {
  APPROVED: { text: "Approved", tone: "good" }, PENDING: { text: "Not decided", tone: "wait" }, REJECTED: { text: "Rejected", tone: "bad" }, WITHDRAWN: { text: "Taken back" },
};

/** What somebody looks for, as sellers read it, with what LiberDoor has checked. */
export function BuyerPart({ active, buyer, person, suspended }: { active: boolean; buyer: Buyer; person: PersonPage["person"]; suspended: boolean }) {
  const { badges, facts, hidden, invites, papers, profileId, seen, status, unfinished } = buyer;
  const [name, fields] = [firstName(person), { buyerProfileId: profileId, seen }];
  const reader = `${name} reads this.`;
  const actions = !active || hidden?.changedAt ? null : hidden ? (
    <>
      <DecideButton action={hideProfile} className="button ghost sm" confirm="Save" danger={false} fields={fields} first={hidden.reason} label="Change reason" reader={reader} reasons={reasonsFrom(PROFILE_HIDINGS)} title="Change the reason" />
      <PressButton action={showProfile} className="button secondary sm" fields={fields}>Show again</PressButton>
    </>
  ) : (
    <DecideButton action={hideProfile} className="button secondary sm" confirm="Hide" fields={fields} label="Hide profile" reader={reader} reasons={reasonsFrom(PROFILE_HIDINGS)} title="Hide this buyer profile">
      {hideText(name, unfinished)}
    </DecideButton>
  );
  const means = actions && hidden ? shownText(name, status, unfinished) : undefined;
  return (
    <Part actions={actions} title="Buyer">
      {hidden ? <State means={means} step={hidden} text="Hidden from sellers" tone="bad" /> : <State {...suspended ? { text: "Not shown while the account is suspended" } : PROFILE[status]} />}
      {invites.got ? <Counts className="soft" parts={[`${countOf(invites.got, "invite")} received`, `${invites.answered} answered`]} /> : null}
      {hidden?.changes?.length === 0 ? <p className="soft">It says the same again as when it was hidden.</p> : null}
      <ProfileWords changes={hidden?.changes ?? []} facts={facts} />
      {badges.length || papers.list.length ? (
        <ul className="rows">
          {badges.map(({ again, covers, id, isTest, type, until }) => (
            <li className="row" key={id}>
              <Icon name="verified" size={24} />
              <div className="row-text"><strong>{labelOf(BADGES, type)}{isTest ? " (test)" : ""}</strong><span className="meta">{covers === null ? "" : `For homes up to ${money(covers)} · `}{badgeUntil(until) || "Without an end"}</span></div>
              {active ? (
                <DecideButton
                  action={endBadge}
                  className="button secondary sm"
                  confirm="End badge"
                  fields={{ badgeId: id }}
                  label={<>End<span className="visually-hidden"> the badge {labelOf(BADGES, type)}</span></>}
                  reader={reader}
                  reasons={badgeEndings(again)}
                  title={`End the badge ${labelOf(BADGES, type)}`}
                >
                  Sellers no longer see it. {name} can send another document.
                </DecideButton>
              ) : null}
            </li>
          ))}
          {papers.list.map(({ href, id, label, reason, sentAt, status: decided }) => (
            <li className="row" key={id}>
              <Icon name="doc" size={24} />
              <div className="row-text">
                <strong><Link className="row-link" href={href}>{label}</Link></strong>
                <span className="meta">Sent <Ago at={sentAt} sentence /></span>
                {reason ? <span className="meta">{reason}</span> : null}
              </div>
              <Status tone={PAPER[decided].tone}>{PAPER[decided].text}</Status>
            </li>
          ))}
        </ul>
      ) : null}
      <More count={papers.more} />
    </Part>
  );
}

const aboutHome = (what: string, home: string) => (what === "invite" ? `the invite for ${home}` : `the chat about ${home}`);

/** What is going on between this person and others. It can be ended here, and never read. Admins end their own in the chat itself, like everybody. */
export function DealsPart({ deals: { list, more }, me, person }: Pick<PersonPage, "deals" | "person"> & { me: string }) {
  if (!list.length) return null;
  return (
    <Part title="Invites and chats">
      <ul className="rows">
        {list.map(({ bought, home, id, other, sentAt, toBuyer, what, words }) => (
          <li className={`row ${styles.deal}`} key={id}>
            <div className="row-text">
              <strong>{home}</strong>
              <span className="meta">{toBuyer ? "To" : "From"} <Link className="link" href={other.href}>{other.name}</Link> ({other.code}), <Ago at={sentAt} sentence /></span>
            </div>
            <Status tone={words.tone}>{words.label}</Status>
            {bought || [other.id, person.id].includes(me) ? null : (
              <DecideButton action={endDeal} className="button secondary sm" confirm="End" fields={{ inviteId: id }} label={<>End<span className="visually-hidden"> {aboutHome(what, home)}</span></>} reader="Only admins read this." reasons={reasonsFrom(DEAL_ENDINGS)} title={`End ${aboutHome(what, home)}`}>
                {firstName(person)} and {firstName(other)} are told that it has ended, but not why. This can&apos;t be undone.
              </DecideButton>
            )}
          </li>
        ))}
      </ul>
      <More count={more} />
    </Part>
  );
}

const OUTCOME: Record<AboutReport["state"], Words> = { ACTED: { text: "Action taken" }, DISMISSED: { text: "Dismissed" }, OPEN: { text: "Not decided", tone: "wait" } };

function ReportRows({ reports: { list, more }, word }: { reports: PersonPage["reports"]["about"]; word: string }) {
  return (
    <>
      <ul className="rows">
        {list.map(({ at, category, href, id, other, outcome, state }) => (
          <li className="row" key={id}>
            <div className="row-text">
              <strong><Link className="row-link" href={href}>{category}</Link></strong>
              <span className="meta">{word} {other}, <Ago at={at} sentence /></span>
              {outcome ? <span className="meta">{outcome}</span> : null}
            </div>
            <Status tone={OUTCOME[state].tone}>{OUTCOME[state].text}</Status>
          </li>
        ))}
      </ul>
      <More count={more} />
    </>
  );
}

export function ReportsPart({ person, reports: { about, by } }: Pick<PersonPage, "person" | "reports">) {
  const name = firstName(person);
  return (
    <>
      {about.list.length ? <Part title={`Reports about ${name}`}><ReportRows reports={about} word="By" /></Part> : null}
      {by.list.length ? <Part title={`Reported by ${name}`}><ReportRows reports={by} word="About" /></Part> : null}
    </>
  );
}
