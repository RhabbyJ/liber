import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AdminTabs } from "../../../components/admin/admin-tabs";
import { DeskFilter, DeskList } from "../../../components/admin/desk-list";
import { KeepFresh } from "../../../components/admin/keep-fresh";
import { NumbersList } from "../../../components/admin/numbers";
import { StartWay } from "../../../components/admin/start-way";
import { TestAdmins } from "../../../components/admin/test-admins";
import { Alert, Empty } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import { number } from "../../../lib/format";
import { DESK_ROWS, deskCases } from "../../../server/admin/desk";
import { SIGN_IN_JOB } from "../../../server/admin/jobs";
import { numbers } from "../../../server/admin/numbers";
import { stuckSignIns } from "../../../server/admin/sign-in";
import { leftFromTesting } from "../../../server/admin/test-admins";
import { waitingCounts } from "../../../server/admin/waiting";
import { troubles } from "../../../server/jobs/health";
import { requireSessionRole } from "../../../server/session";
import { testingMode } from "../../../server/testing-mode";
import { confidentialDocumentAccessEnabled } from "../../../server/verification/document-access";
import { CASE_LISTS } from "@liber/validators";
import styles from "./desk.module.css";
import { NumbersSkeleton } from "./skeletons";

export const metadata: Metadata = { title: "Admin" };

/** What waits for a decision, the oldest first, and how LiberDoor goes. */
export default async function DeskPage({ searchParams }: PageProps<"/admin">) {
  const { id } = await requireSessionRole("ADMIN", "/admin");
  const [{ show }, counts] = await Promise.all([searchParams, waitingCounts(id)]);
  // The last one of a kind is decided: the rest, not an empty list.
  const list = CASE_LISTS.find((one) => one === show && counts[one]) ?? "all";
  const [cases, problems, stuck, left] = await Promise.all([deskCases(list, id), troubles(), stuckSignIns(), leftFromTesting(id)]);
  // One of these has a line of its own, with the person it is about.
  const others = stuck.length ? problems.filter(({ text }) => !text.startsWith(`"${SIGN_IN_JOB}"`)) : problems;
  const closed = !confidentialDocumentAccessEnabled() && counts.homes + counts.documents > 0;

  return (
    <Page tabs={<AdminTabs current="desk" />} title="Admin" width="wide">
      <KeepFresh waiting={counts.all} />
      <StartWay href={list === "all" ? "/admin" : `/admin?show=${list}`} label="Desk" />
      {others.length || stuck.length || left || closed ? (
        <div className={`stack tight ${styles.notices}`}>
          {left ? <TestAdmins left={left} /> : null}
          {others.length ? <Alert action={<Link className="link" href={others[0]!.href}>See health</Link>} tone="bad">{others.map(({ text }) => text).join(" ")}</Alert> : null}
          {stuck.map(({ id: key, person, suspended }) => (
            <Alert action={<Link className="link" href={person.href}>Open</Link>} key={key} tone="bad">
              {suspended ? `The login service doesn't know yet that ${person.name} is suspended.` : `${person.name} can't log in yet, although the account is active again.`}
            </Alert>
          ))}
          {closed ? <Alert>Private documents can&apos;t be opened at the moment. Homes and documents have to wait.</Alert> : null}
        </div>
      ) : null}
      <div className="split">
        <section aria-labelledby="waiting" className={styles.queue}>
          {counts.all ? (
            <>
              <h2 id="waiting">{number(counts.all)} waiting for a decision</h2>
              <DeskFilter counts={counts} current={list} />
              <DeskList cases={cases} />
              {counts[list] > DESK_ROWS ? <p className={`meta ${styles.more}`}>The next ones move up as you decide.</p> : null}
            </>
          ) : <div id="waiting"><Empty icon="check" title="Nothing is waiting">New requests appear here by themselves.</Empty></div>}
        </section>
        <aside aria-labelledby="numbers" className="rail card">
          <h2 id="numbers">How it goes</h2>
          <Suspense fallback={<NumbersSkeleton />}><HowItGoes /></Suspense>
          {testingMode() ? <p className={`meta ${styles.testing}`}>Testing mode is on. Everybody is an admin.</p> : null}
        </aside>
      </div>
    </Page>
  );
}

async function HowItGoes() {
  return <NumbersList {...await numbers()} />;
}
