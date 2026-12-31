import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { AdminTabs } from "../../../components/admin/admin-tabs";
import { TestAdmins } from "../../../components/admin/test-admins";
import { Icon } from "../../../components/icon";
import { Status } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import { Ago } from "../../../components/ui/time";
import { countOf, number } from "../../../lib/format";
import { checkup } from "../../../server/admin/health";
import { leftFromTesting } from "../../../server/admin/test-admins";
import type { JobHealth, JobState } from "../../../server/jobs/health";
import { failedMail, IN_SETTINGS, type FailedMail, type MailHealth } from "../../../server/notify/health";
import { requireSessionRole } from "../../../server/session";
import styles from "./health.module.css";
import { KeepFresh, TryAgain } from "./parts";

export const metadata: Metadata = { title: "Health" };

const SHOWN = 20;
const STATES: Record<JobState, { tone?: "bad" | "good"; word: string }> = {
  FAILED: { tone: "bad", word: "Failed" },
  LATE: { tone: "bad", word: "Late" },
  NEW: { word: "Not run yet" },
  OK: { tone: "good", word: "OK" },
  RUNNING: { tone: "good", word: "Running" },
};

/** Whether LiberDoor works, for an admin who looks in now and then. What only a developer has a use for is folded away. */
export default async function HealthPage() {
  const me = await requireSessionRole("ADMIN", "/admin/health");
  const [{ checks, jobs, mail }, lost, left] = await Promise.all([checkup(), failedMail(SHOWN), leftFromTesting(me.id)]);

  return (
    <Page tabs={<AdminTabs current="health" />} title="Admin" width="wide">
      <KeepFresh />
      {left ? <div className={styles.left}><TestAdmins left={left} /></div> : null}
      <section aria-labelledby="checks" className="section">
        <h2 id="checks" tabIndex={-1}>{checks.some(({ troubles }) => troubles.length) ? "Something needs you" : "Everything is running"}</h2>
        <ul className="rows">
          {checks.map(({ name, text, troubles }) => (
            <li className={`row ${styles.row}`} key={name}>
              <span className="row-text">
                <strong>{name}</strong>
                {troubles.length ? troubles.map((trouble) => (
                  <Fragment key={trouble.text}><span className={styles.reason}>{trouble.text}</span>{trouble.todo ? <span className="soft">{trouble.todo}</span> : null}</Fragment>
                )) : <span className="soft">{text}</span>}
              </span>
              <span className={styles.state}><Status tone={troubles.length ? "bad" : "good"}>{troubles.length ? "Needs a look" : "OK"}</Status></span>
            </li>
          ))}
        </ul>
      </section>
      <Lost lost={lost} mail={mail} />
      <details className={`section ${styles.details}`} open={jobs.some(isBad)}>
        <summary>Details<Icon name="chevron-down" size={20} /></summary>
        <div className="stack">
          <h3>Emails</h3>
          <dl className={styles.numbers}>
            <div><dt>Sent today</dt><dd>{number(mail.sentToday)}</dd></div>
            <div><dt>Waiting</dt><dd>{number(mail.waiting)}</dd></div>
            <div><dt>Not sent</dt><dd>{number(mail.failed)}</dd></div>
          </dl>
          {mail.from ? <p className="meta">Sent as {mail.from}</p> : null}
          {mail.answered ? null : <p className="meta">Nobody can write to us: LIBER_SUPPORT_EMAIL, the address for answers, is not set. {IN_SETTINGS}</p>}
          <h3>Jobs</h3>
          <ul className={`rows ${styles.jobs}`}>{[...jobs.filter(isBad), ...jobs.filter((job) => !isBad(job))].map((job) => <JobRow job={job} key={job.name} />)}</ul>
        </div>
      </details>
    </Page>
  );
}

/** Given up on. Somebody can send them again, or see who missed what. */
function Lost({ lost, mail }: { lost: FailedMail[]; mail: MailHealth }) {
  if (!lost.length) return null;
  // Without a sender "Try again" would promise something that cannot happen.
  const canRetry = !mail.missing.length;
  return (
    <section aria-labelledby="lost" className="section">
      <div className="spread">
        <h2 id="lost">Emails that were not sent</h2>
        {canRetry && mail.failed > 1 ? <TryAgain backTo="checks" /> : null}
      </div>
      <ul className="rows">
        {lost.map(({ at, id, person, reason, subject }) => (
          <li className={`row ${styles.row} ${styles.lost}`} key={id}>
            <span className="row-text">
              <strong>{subject}</strong>
              <span className={styles.reason}>{reason}</span>
              <span className="meta">
                {person ? <>To <Link className="link" href={`/admin/people/${person.id}`}>{person.name}</Link>, </> : null}<Ago at={at} sentence={Boolean(person)} />
              </span>
            </span>
            {canRetry ? <TryAgain backTo="checks" id={id} subject={subject} /> : null}
          </li>
        ))}
      </ul>
      {mail.failed > lost.length ? <p className="meta">And {number(mail.failed - lost.length)} older.</p> : null}
    </section>
  );
}

const UNITS = [[1_440, "day"], [60, "hour"], [1, "minute"]] as const;
/** What stands after "every": "5 minutes", "day". */
function rhythm(minutes: number) {
  const [size, unit] = UNITS.find(([length]) => minutes % length === 0)!;
  return minutes === size ? unit : countOf(minutes / size, unit);
}

const took = (seconds: number) => (seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(1)} s`);
const isBad = ({ state }: JobHealth) => STATES[state].tone === "bad";

function JobRow({ job }: { job: JobHealth }) {
  const { tone, word } = STATES[job.state];
  // What is counted is named in the plural: "homes", "job records".
  const did = Object.entries(job.did).map(([what, count]) => `${number(count)} ${count === 1 ? what.replace(/s$/, "") : what}`);
  return (
    <li className={`row ${styles.row} ${isBad(job) ? styles.bad : ""}`}>
      <span className="row-text">
        <strong>{job.name}</strong>
        {job.error ? <span className={styles.reason}>{job.error}</span> : null}
        {job.state === "LATE" ? <span className={styles.reason}>It should run every {rhythm(job.every)}.</span> : null}
        <span className="meta">
          {job.lastRun ? <><Ago at={job.lastRun} />{job.seconds === null ? null : `, took ${took(job.seconds)}`}</> : `Every ${rhythm(job.every)}`}
        </span>
        {did.length ? <span className="meta">Last 24 hours: {did.join(", ")}</span> : null}
      </span>
      <span className={styles.state}><Status tone={tone}>{word}</Status></span>
    </li>
  );
}
