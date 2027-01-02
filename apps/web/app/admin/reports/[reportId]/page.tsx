import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { BeforeList } from "../../../../components/admin/before-list";
import { CaseBar } from "../../../../components/admin/case-bar";
import { CaseHead } from "../../../../components/admin/case-head";
import { DecidingProvider } from "../../../../components/admin/deciding";
import { ToDecision } from "../../../../components/admin/decision-bar";
import { Excerpt } from "../../../../components/admin/excerpt";
import { KeepFresh } from "../../../../components/admin/keep-fresh";
import { PersonLine } from "../../../../components/admin/person-line";
import { ProfileWords } from "../../../../components/admin/profile-words";
import { Status } from "../../../../components/ui/feedback";
import { Page } from "../../../../components/ui/page";
import { Ago } from "../../../../components/ui/time";
import { date } from "../../../../lib/format";
import { firstName } from "../../../../lib/person";
import { reportCase } from "../../../../server/admin/report-case";
import { openedFrom, waitingTotal } from "../../../../server/admin/waiting";
import { requireSessionRole } from "../../../../server/session";
import { ReportDecision } from "./decision";
import styles from "./report.module.css";

type Route = PageProps<"/admin/reports/[reportId]">;
const hrefOf = (reportId: string) => `/admin/reports/${encodeURIComponent(reportId)}`;
/** Read once for the title and the page. */
const read = cache(async (reportId: string) => {
  const me = await requireSessionRole("ADMIN", hrefOf(reportId));
  const found = await reportCase(reportId, me.id);
  if (!found) notFound();
  return { found, me };
});

export async function generateMetadata({ params }: Route): Promise<Metadata> {
  const { found } = await read((await params).reportId);
  return { title: `Report about ${found.reported.name}` };
}

/** What was said in a chat or on a buyer's page, who reported it, and what happened before with the same person. */
export default async function ReportPage({ params, searchParams }: Route) {
  const { reportId } = await params;
  const { found, me } = await read(reportId);
  const href = hrefOf(reportId);
  const [frame, waiting] = await Promise.all([openedFrom((await searchParams).show, href, me.id), waitingTotal(me.id)]);
  const { category, chat, details, earlier, facts, hidden, page, reported, reporter, seen, since } = found;
  const [name, other] = [firstName(reported), firstName(reporter)];

  return (
    <Page width="wide">
      <DecidingProvider key={href}>
        <CaseBar back={{ href: reported.href, label: reported.name }} frame={frame} here={{ href, label: "Report" }} />
        <KeepFresh waiting={waiting} />
        <CaseHead title={category}>
          <p className="soft">
            {chat ? <>In the chat about <Link className="link" href={chat.home.href}>{chat.home.name}</Link></> : <>On <Link className="link" href={reported.href}>{name}&apos;s buyer page</Link></>}
            , reported <Ago at={since} sentence />
          </p>
        </CaseHead>
        <ToDecision />
        <div className="split">
          <div>
            {details ? <section className="section"><h2>What {other} says</h2><p className={styles.details}>{details}</p></section> : null}
            {chat ? (
              <section className="section">
                <div className="spread"><h2>What was said</h2>{hidden ? <Status>The message is hidden from both</Status> : null}</div>
                <div><Excerpt earlier={chat.earlierMessages} lines={chat.lines} reported={reported.name} reporter={reporter.name} /></div>
                <p className="meta">Kept when it was reported. Admins see nothing else of a chat.</p>
              </section>
            ) : null}
            {page ? (
              <section className="section">
                <div className="spread"><h2>What the page said</h2>{hidden ? <Status>The profile is hidden</Status> : null}</div>
                <ProfileWords {...page} />
                <p className="meta">Kept when it was reported.{page.changes.length ? "" : " The page still says the same."}</p>
              </section>
            ) : null}
          </div>
          <aside className="rail">
            <section className="section">
              <h2>About</h2>
              <PersonLine known={{ open: 0, reports: 0, sameName: false, suspendedBefore: reported.suspendedBefore }} person={reported}>{reported.side}, joined {date(reported.since)}</PersonLine>
              {reported.suspended ? <Status tone="bad">Suspended</Status> : reported.closed ? <Status tone="wait">Closed by them</Status> : null}
              <ul className={`soft ${styles.facts}`}>{facts.map((fact) => <li key={fact}>{fact}</li>)}</ul>
            </section>
            <section className="section">
              <h2>Reported by</h2>
              <PersonLine person={reporter}>{reporter.side}</PersonLine>
            </section>
            <section className="section">
              <h2>Other reports about {name}</h2>
              {earlier.list.length ? (
                <BeforeList
                  list={earlier.list.map(({ at, by, category: about, decided, href: to, id, status }) => ({
                    id,
                    note: decided ? <>{status === "DISMISSED" ? "Dismissed" : "Decided"} by {decided.by}, <Ago at={decided.at} sentence />{decided.words ? `: ${decided.words}` : ""}</> : "Not decided",
                    what: <><Link className="link" href={to}>{about}</Link>, reported by {by}, <Ago at={at} sentence /></>,
                  }))}
                  more={earlier.more}
                />
              ) : <p className="soft">None</p>}
            </section>
          </aside>
        </div>
        <ReportDecision fields={{ reportId, seen, ...frame ? { show: frame.list } : {} }} found={found} />
      </DecidingProvider>
    </Page>
  );
}
