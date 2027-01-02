import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { CaseBar } from "../../../../components/admin/case-bar";
import { CaseHead } from "../../../../components/admin/case-head";
import { DecidingProvider } from "../../../../components/admin/deciding";
import { HistoryList } from "../../../../components/admin/history-list";
import { KeepFresh } from "../../../../components/admin/keep-fresh";
import { PeopleBar } from "../../../../components/admin/people-bar";
import { PressButton } from "../../../../components/admin/press-button";
import { Avatar } from "../../../../components/ui/avatar";
import { Alert, Status } from "../../../../components/ui/feedback";
import { Page } from "../../../../components/ui/page";
import { Ago } from "../../../../components/ui/time";
import { historyHref } from "../../../../lib/admin-history";
import { firstName } from "../../../../lib/person";
import { CLOSED } from "../../../../server/account/door";
import { restorePerson, updateSignIn } from "../../../../server/admin/actions";
import { history } from "../../../../server/admin/history";
import { personPage } from "../../../../server/admin/person";
import { openedFrom, waitingTotal } from "../../../../server/admin/waiting";
import { requireSessionRole } from "../../../../server/session";
import { AccountPart } from "./account";
import { PersonDecision } from "./decision";
import { BuyerPart, DealsPart, ReportsPart, SellerPart } from "./parts";
import styles from "./person.module.css";

const LATEST = 5;

type Route = PageProps<"/admin/people/[userId]">;
const hrefOf = (userId: string) => `/admin/people/${encodeURIComponent(userId)}`;
/** Read once for the title and the page. */
const read = cache(async (userId: string) => {
  const me = await requireSessionRole("ADMIN", hrefOf(userId));
  const found = await personPage(userId, me.id);
  if (!found) notFound();
  return { found, me };
});

export async function generateMetadata({ params }: Route): Promise<Metadata> {
  return { title: (await read((await params).userId)).found.person.name };
}

/** Everything about one account, and everything an admin can do about it. */
export default async function PersonDetailPage({ params, searchParams }: Route) {
  const { userId } = await params;
  const { found, me } = await read(userId);
  const href = hrefOf(userId);
  const [frame, waiting, latest] = await Promise.all([
    openedFrom((await searchParams).show, href, me.id), waitingTotal(me.id), history({ before: "", kind: "", person: userId }, me.id, LATEST),
  ]);
  const { admin, buyer, deals, email, idCheck, isDeleted, known, mine, person, reports, seller, signIn, suspended } = found;
  const name = firstName(person);
  const here = { href, label: person.name };
  /** What can be changed at the moment: nothing about oneself, and nothing of a suspended account but the account itself. */
  const active = !suspended && !mine;
  const waits = active && Boolean(seller?.since || buyer?.hidden?.changedAt);

  return (
    <Page width="wide">
      <DecidingProvider key={href}>
        {frame ? <CaseBar frame={frame} here={here} /> : <PeopleBar here={here} keys={waits} />}
        <KeepFresh waiting={waiting} />
        <CaseHead picture={<Avatar person={person} size={64} />} title={person.name}>
          {email === person.name || isDeleted ? null : <p className="soft">{email}</p>}
          <p className="fine">{person.code}</p>
          {known.suspendedBefore ? <Status tone="wait">Suspended before</Status> : null}
        </CaseHead>
        {suspended || signIn ? (
          <div className={`stack tight ${styles.notices}`}>
            {isDeleted ? <Alert title="This account was deleted." tone="info">Only what others still need is left: chats, letters and payments.</Alert> : suspended ? (
              <Alert action={<PressButton action={restorePerson} className="button secondary sm" fields={{ seen: found.seen, userId }}>Restore</PressButton>} title={suspended.reason === CLOSED ? `${name} closed this account.` : "This account is suspended."} tone={suspended.reason === CLOSED ? "info" : "bad"}>
                {suspended.reason === CLOSED ? null : <>{suspended.reason}{suspended.by && suspended.at ? <> By {suspended.by}, <Ago at={suspended.at} sentence />.</> : null}</>}
                {" "}Restoring lets {name} log in again{admin ? ", as an admin" : ""}. What has ended stays ended.
              </Alert>
            ) : null}
            {signIn ? (
              <Alert action={<PressButton action={updateSignIn} className="button secondary sm" fields={{ userId }}>Try again</PressButton>} tone={signIn.failed ? "bad" : "wait"}>
                {suspended ? `The login service doesn't know yet that ${name} is suspended.` : `${name} can't log in yet, although the account is active again.`}
                {signIn.givenUp ? "" : " We keep trying."}
              </Alert>
            ) : null}
          </div>
        ) : null}
        <div className="split">
          <div className={styles.parts}>
            {seller ? <SellerPart active={active} hasId={idCheck?.isDone ?? false} person={person} seller={seller} suspended={suspended !== null} /> : null}
            {buyer ? <BuyerPart active={active} buyer={buyer} person={person} suspended={suspended !== null} /> : null}
            <DealsPart deals={deals} me={me.id} person={person} />
            <ReportsPart person={person} reports={reports} />
            {latest.entries.length ? (
              <section className="section">
                <h2>Decisions</h2>
                <HistoryList days entries={latest.entries} />
                {latest.next ? <p><Link className="link" href={historyHref({ person: userId })}>See all</Link></p> : null}
              </section>
            ) : seller || buyer ? null : <p className="soft">Nothing here yet.</p>}
          </div>
          <aside className={`rail card ${styles.account}`}><AccountPart found={found} me={me.id} /></aside>
        </div>
        <PersonDecision found={found} show={frame?.list} />
      </DecidingProvider>
    </Page>
  );
}
