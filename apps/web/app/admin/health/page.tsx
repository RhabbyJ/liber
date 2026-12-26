import type { Metadata } from "next";
import Link from "next/link";
import { AdminTabs } from "../../../components/admin/admin-tabs";
import { TestAdmins } from "../../../components/admin/test-admins";
import { Alert, Status } from "../../../components/ui/feedback";
import { Page } from "../../../components/ui/page";
import { Ago } from "../../../components/ui/time";
import { countOf, number } from "../../../lib/format";
import { leftFromTesting } from "../../../server/admin/test-admins";
import { jobHealth, jobTroubles, type JobHealth, type JobState } from "../../../server/jobs/health";
import { failedMail, IN_SETTINGS, mailHealth, type FailedMail, type MailHealth } from "../../../server/notify/health";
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

/** Whether everything that runs by itself does, for an admin who looks in now and then. */
export default async function HealthPage() {
  const me = await requireSessionRole("ADMIN", "/admin/health");
  const [jobs, mail, lost, left] = await Promise.all([jobHealth(), mailHealth(), failedMail(SHOWN), leftFromTesting(me.id)]);
  const troubles = [...jobTroubles(jobs), ...mail.troubles];

  return (
    <Page tabs={<AdminTabs current="health" />} title="Admin" width="wide">
      <KeepFresh />
      <div className={`stack tight ${styles.summary}`}>
        {left ? <TestAdmins left={left} /> : null}
        {troubles.length
          ? troubles.map(({ text, todo }) => <Alert key={text} title={todo ? text : undefined} tone="bad">{todo ?? text}</Alert>)
          : <Status tone="good">Everything is running</Status>}
      </div>
      <Emails lost={lost} mail={mail} />
      <section aria-labelledby="jobs" className="section">
        <h2 id="jobs">Jobs</h2>
        <ul className={`rows ${styles.jobs}`}>{[...jobs.filter(isBad), ...jobs.filter((job) => !isBad(job))].map((job) => <JobRow job={job} key={job.name} />)}</ul>
      </section>
    </Page>
  );
}

function Emails({ lost, mail }: { lost: FailedMail[]; mail: MailHealth }) {
  // Without a sender "Try again" would promise something that cannot happen.
  const canRetry = !mail.missing.length;
  return (
    <section aria-labelledby="emails" className="section">
      <h2 id="emails" tabIndex={-1}>Emails</h2>
      <dl className={styles.numbers}>
        <div><dt>Sent today</dt><dd>{number(mail.sentToday)}</dd></div>
        <div><dt>Waiting</dt><dd>{number(mail.waiting)}</dd></div>
        <div><dt>Not sent</dt><dd>{number(mail.failed)}</dd></div>
      </dl>
      {mail.from ? <p className="meta">Sent as {mail.from}</p> : null}
      {mail.answered ? null : <p className="meta">Nobody can write to us: LIBER_SUPPORT_EMAIL, the address for answers, is not set. {IN_SETTINGS}</p>}
      {mail.pretending ? <p className="meta">On this computer emails are only pretended.</p> : null}
      {lost.length ? (
        <>
          <div className="spread">
            <h3>Not sent</h3>
            {canRetry && mail.failed > 1 ? <TryAgain backTo="emails" /> : null}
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
                {canRetry ? <TryAgain backTo="emails" id={id} subject={subject} /> : null}
              </li>
            ))}
          </ul>
          {mail.failed > lost.length ? <p className="meta">And {number(mail.failed - lost.length)} older.</p> : null}
        </>
      ) : null}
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
